require("dotenv").config();
const express = require("express");
const bodyParser = require("body-parser");
const { getSheetData, appendRow } = require("./googleSheets");
const Twilio = require("twilio");
const OpenAI = require("openai");

const app = express();
app.use(bodyParser.urlencoded({ extended: false }));
app.use(bodyParser.json());

// Twilio setup
const twilioClient = Twilio(
  process.env.TWILIO_ACCOUNT_SID,
  process.env.TWILIO_AUTH_TOKEN
);

// OpenAI setup
const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const BUSINESS_MASTER_SHEET_ID = process.env.BUSINESS_MASTER_SHEET_ID;
const userStates = new Map();

// Identify which business this WhatsApp number belongs to
async function getBusinessByNumber(number) {
  try {
    const masterSheet = await getSheetData(
      BUSINESS_MASTER_SHEET_ID,
      "Sheet1!A:D"
    );
    if (!masterSheet || masterSheet.length === 0) return null;

    const cleanNumber = number.replace("whatsapp:", "");
    for (let i = 1; i < masterSheet.length; i++) {
      const row = masterSheet[i];
      if (row && (row[1] === number || row[1] === cleanNumber)) {
        return {
          name: row[0] || "Grand Supreme Hotel",
          number: row[1],
          faqSheetId: row[2] || "",
          leadSheetId: row[3] || "",
        };
      }
    }
    return null;
  } catch (error) {
    console.error("Error getting business by number:", error);
    return null;
  }
}

// Get FAQ data
async function getFAQData(business) {
  try {
    if (!business.faqSheetId) return null;
    const faqData = await getSheetData(business.faqSheetId, "A:B");
    return faqData && faqData.length ? faqData : null;
  } catch (error) {
    console.error("Error loading FAQ data:", error);
    return null;
  }
}

// Create knowledge base
function createKnowledgeBase(faqData) {
  let base = `
GRAND SUPREME HOTEL - 5 STAR LUXURY ACCOMMODATION
Check-in: 3 PM | Check-out: 12 PM
Contact: +1 (555) 5000 | info@grandsupreme.com
`.trim();

  if (faqData) {
    base += "\n\nFREQUENTLY ASKED QUESTIONS:\n";
    const start = faqData[0][0].toLowerCase().includes("question") ? 1 : 0;
    for (let i = start; i < faqData.length; i++) {
      const [q, a] = faqData[i];
      if (q && a) base += `\nQ: ${q}\nA: ${a}`;
    }
  }
  return base;
}

// Generate AI response using OpenAI
async function generateAIResponse(userMessage, business) {
  try {
    const faqData = await getFAQData(business);
    const knowledgeBase = createKnowledgeBase(faqData);

    const prompt = `
You are Alex, a friendly, warm, and professional hotel concierge at Grand Supreme Hotel.
Respond like a real person on WhatsApp — short, natural, polite, and human-like (not robotic).
Use the hotel's info below to answer questions.

HOTEL INFORMATION:
${knowledgeBase}

GUEST MESSAGE: "${userMessage}"
`;

    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini", // lightweight, fast, cost-effective
      messages: [
        {
          role: "system",
          content: "You are Alex, a professional hotel concierge.",
        },
        { role: "user", content: prompt },
      ],
      temperature: 0.7,
      max_tokens: 300,
    });

    const text = response.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error("Empty response from OpenAI");
    console.log("✅ OpenAI response generated successfully");
    return text;
  } catch (error) {
    console.error("❌ OpenAI API error:", error.message);
    return getIntelligentResponse(userMessage);
  }
}

// Intelligent fallback replies
function getIntelligentResponse(msg) {
  msg = msg.toLowerCase();
  if (msg.includes("wifi"))
    return "Yes, we offer free high-speed WiFi throughout the hotel. 📶";
  if (msg.includes("pool"))
    return "Our rooftop infinity pool offers breathtaking views! 🌇 Open 6AM–10PM.";
  if (msg.includes("price") || msg.includes("rate"))
    return "Rooms start at $200/night. Deluxe and suite options also available.";
  if (msg.includes("book") || msg.includes("reserve"))
    return "I'd be happy to help you book a stay! Could you please share your name? 📝";
  return "Thank you for your message! How can I assist you with your stay today? 🌟";
}

// Clean response text
function cleanResponse(text) {
  return text?.replace(/^(OK|Okay|Ok)[\s.,!:-]*/gi, "").trim();
}

// Send WhatsApp message
async function sendMessage(to, message) {
  try {
    if (!message) return;
    const clean = cleanResponse(message);
    await twilioClient.messages.create({
      from: process.env.TWILIO_WHATSAPP_NUMBER,
      to,
      body: clean,
    });
    console.log("📤 Sent message to", to);
  } catch (error) {
    console.error("❌ Error sending WhatsApp message:", error.message);
  }
}

// Twilio webhook
app.post("/webhook", async (req, res) => {
  let from = req.body.From;
  let message = req.body.Body?.trim();
  res.set("Content-Type", "text/xml");
  res.send("<Response></Response>"); // Immediate Twilio ACK

  try {
    if (!message) return;
    console.log("📩 Message from:", from, "|", message);

    const business = await getBusinessByNumber(from);
    if (!business) {
      await sendMessage(
        from,
        "Hello! 👋 I'm Alex from Grand Supreme Hotel. How can I assist you?"
      );
      return;
    }

    // Handle conversation state (lead collection)
    const state = userStates.get(from) || { step: null, temp: {} };

    if (state.step === "collect_name") {
      state.temp.name = message;
      state.step = "collect_phone";
      userStates.set(from, state);
      return sendMessage(
        from,
        `Great, ${message}! 📞 Could you please share your contact number?`
      );
    }

    if (state.step === "collect_phone") {
      state.temp.phone = message;
      userStates.delete(from);
      if (business.leadSheetId) {
        await appendRow(business.leadSheetId, "Sheet1!A:C", [
          state.temp.name,
          message,
          new Date().toISOString(),
        ]);
      }
      return sendMessage(
        from,
        `Thanks, ${state.temp.name}! ✅ Our team will contact you soon. For urgent bookings, call +1 (555) 5000.`
      );
    }

    // Lead trigger keywords
    const leadTriggers = ["book", "reserve", "price", "availability", "quote"];
    if (leadTriggers.some((k) => message.toLowerCase().includes(k))) {
      userStates.set(from, { step: "collect_name", temp: {} });
      return sendMessage(
        from,
        "Sure! 🏨 May I have your full name to begin the booking process?"
      );
    }

    // Help
    if (message.toLowerCase().includes("help")) {
      return sendMessage(
        from,
        "Hi! I'm Alex 🌟 I can help you with:\n• Room types & pricing\n• Dining options\n• Amenities\n• Booking\n• Special offers"
      );
    }

    // AI response
    const aiReply = await generateAIResponse(message, business);
    await sendMessage(from, aiReply);
  } catch (error) {
    console.error("❌ Webhook error:", error);
    await sendMessage(
      from,
      "I'm sorry, I'm experiencing some issues right now. Please try again shortly 🙏"
    );
  }
});

// Health check
app.get("/health", (req, res) => {
  res.json({
    status: "OK",
    model: "OpenAI GPT-4o-mini",
    timestamp: new Date().toISOString(),
  });
});

// Root route
app.get("/", (req, res) => {
  res.send(`
  <html><body style="font-family:Arial;text-align:center;margin-top:50px;">
    <h1>🏨 WhatsApp AI Concierge (OpenAI Version)</h1>
    <p>Status: Running ✅</p>
    <p>Model: GPT-4o-mini (OpenAI)</p>
    <p><a href="/health">Check /health</a></p>
  </body></html>`);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`🤖 Using OpenAI GPT-4o-mini for responses`);
});
