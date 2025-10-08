require("dotenv").config();
const express = require("express");
const bodyParser = require("body-parser");
const { getSheetData, appendRow } = require("./googleSheets");
const Twilio = require("twilio");
// const { GoogleGenerativeAI } = require("@google/generative-ai");
const { GoogleGenAI } = require("@google/genai");
const app = express();
app.use(bodyParser.urlencoded({ extended: false }));
app.use(bodyParser.json());

// Twilio setup
const twilioClient = Twilio(
  process.env.TWILIO_ACCOUNT_SID,
  process.env.TWILIO_AUTH_TOKEN
);

const BUSINESS_MASTER_SHEET_ID = process.env.BUSINESS_MASTER_SHEET_ID;
const userStates = new Map();

// Identify which business this WhatsApp number belongs to
async function getBusinessByNumber(number) {
  try {
    const masterSheet = await getSheetData(
      BUSINESS_MASTER_SHEET_ID,
      "Sheet1!A:D"
    );

    if (!masterSheet || masterSheet.length === 0) {
      console.log("Master sheet is empty or not found");
      return null;
    }

    console.log("Master sheet found with", masterSheet.length, "rows");

    const cleanNumber = number.replace("whatsapp:", "");
    for (let i = 1; i < masterSheet.length; i++) {
      const row = masterSheet[i];
      if (
        row &&
        row.length >= 2 &&
        (row[1] === number || row[1] === cleanNumber)
      ) {
        return {
          name: row[0] || "Grand Supreme Hotel",
          number: row[1],
          faqSheetId: row[2] || "",
          leadSheetId: row[3] || "",
        };
      }
    }

    console.log("No business found for number:", number);
    return null;
  } catch (error) {
    console.error("Error getting business by number:", error);
    return null;
  }
}

// Get FAQ data from Google Sheets
async function getFAQData(business) {
  try {
    if (!business.faqSheetId || business.faqSheetId === "") {
      console.log("No FAQ sheet ID provided");
      return null;
    }

    console.log("Fetching FAQ data from sheet:", business.faqSheetId);
    const faqData = await getSheetData(business.faqSheetId, "A:B");

    if (!faqData || faqData.length === 0) {
      console.log("FAQ sheet is empty");
      return null;
    }

    console.log("FAQ Data loaded:", faqData.length, "rows");
    return faqData;
  } catch (error) {
    console.error("Error loading FAQ data:", error);
    return null;
  }
}

// Create knowledge base from FAQ data
function createKnowledgeBase(faqData) {
  let knowledgeBase = `
GRAND SUPREME HOTEL - 5 STAR LUXURY ACCOMMODATION

CORE INFORMATION:
- Hotel Name: Grand Supreme Hotel
- Star Rating: 5-star luxury
- Location: Prime diplomatic district with panoramic city and waterfront views
- Check-in: 3:00 PM | Check-out: 12:00 PM
- Contact: +1 (555) 5000 | info@grandsupreme.com

DINING OPTIONS:
• The Zenith: Fine dining restaurant with international cuisine
• La Piazza: Authentic Italian restaurant
• The Pearl Lounge: 24-hour café and lounge

AMENITIES & SERVICES:
• Rooftop infinity pool with city views
• World-class spa and wellness center
• 24-hour fitness center
• Concierge service
• Business center
• Meeting and event spaces
• Valet parking ($30 per night)
• Complimentary high-speed WiFi throughout hotel
• Same-day laundry and dry cleaning
• 24-hour room service
• Pet-friendly (small pets under 15kg allowed with $75 cleaning fee)

SPECIAL OFFERS:
• 20% discount for stays of 3 nights or longer
• Seasonal packages available
• Corporate rates for business travelers

ROOM TYPES & PRICING:
• Standard Room: Starting at $200/night
• Deluxe Room: Starting at $280/night  
• Executive Suite: Starting at $400/night
• Presidential Suite: Starting at $700/night

POLICIES:
• Early check-in and late check-out subject to availability
• Children under 12 stay free with parents
• Free cancellation up to 48 hours before arrival
`.trim();

  // Add FAQ data if available
  if (faqData) {
    knowledgeBase += "\n\nFREQUENTLY ASKED QUESTIONS:\n";

    const startIndex =
      faqData[0] &&
      faqData[0][0] &&
      (faqData[0][0].toLowerCase().includes("question") ||
        faqData[0][0].toLowerCase().includes("q&a"))
        ? 1
        : 0;

    for (let i = startIndex; i < faqData.length; i++) {
      const row = faqData[i];
      if (row && row.length >= 2 && row[0] && row[1]) {
        knowledgeBase += `\nQ: ${row[0].trim()}\nA: ${row[1].trim()}\n`;
      }
    }
  }

  return knowledgeBase;
}

// Generate AI response using direct API call to Gemini
// NEW - Initialize the Google AI Client
// const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Generate AI response using the official Google AI SDK for Node.js
// Generate AI response using the official Google AI SDK for Node.js
async function generateAIResponse(userMessage, business) {
  try {
    console.log("Getting FAQ data for business...");
    const faqData = await getFAQData(business);
    const knowledgeBase = createKnowledgeBase(faqData);

    console.log("Generating AI response via Google AI SDK...");

    // This is the model you are using. "gemini-1.5-flash-latest" is the new recommended model.
    // const model = genAI.getGenerativeModel({
    //   model: "gemini-1.5-flash-latest",
    // });

    const prompt = `
You are Alex, a friendly and professional concierge at Grand Supreme Hotel. You're having a natural WhatsApp conversation with a potential guest.

IMPORTANT: Respond naturally and conversationally as if you're a real hotel concierge. Do NOT sound like an AI assistant.

HOTEL INFORMATION (use this for all answers):
${knowledgeBase}

GUEST'S MESSAGE: "${userMessage}"

Respond in a warm, helpful, and natural way. Be conversational and human-like. Use appropriate emojis occasionally. If you need to direct them to call, do it naturally.

Your response:
`.trim();

    // const result = await model.generateContent(prompt);
    // const response = await result.response;
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: `${prompt}`,
    });
    let text = response.text;

    // Clean response
    text = cleanResponse(text);

    if (text && text.length > 10) {
      console.log("✅ AI response generated successfully via SDK");
      return text;
    }

    throw new Error("Generated response was too short or empty.");
  } catch (error) {
    console.error("❌ Google AI SDK call failed:", error);
    // Use intelligent context-aware responses as fallback
    return getIntelligentResponse(userMessage);
  }
}

// Clean response
function cleanResponse(text) {
  if (!text) return text;

  return text
    .replace(/^(OK|Okay|Ok)[\s.,!:-]*/gi, "")
    .replace(/[\s.,!:-]*(OK|Okay|Ok)$/gi, "")
    .trim();
}

// Intelligent fallback responses
function getIntelligentResponse(userMessage) {
  const message = userMessage.toLowerCase().trim();

  if (
    message.includes("wifi") ||
    message.includes("internet") ||
    message.includes("wife")
  ) {
    return "Absolutely! We provide complimentary high-speed WiFi throughout the entire hotel - in all rooms, restaurants, and common areas. The network is 'GrandSupreme-Guest' and connects automatically without a password. Perfect for streaming and video calls! 📶";
  } else if (
    message.includes("parking") ||
    message.includes("car") ||
    message.includes("vehicle")
  ) {
    return "We offer convenient valet parking for $30 per night, or you can use our secure underground self-parking. Both options include 24/7 security surveillance. Would you like me to arrange valet service for your stay? 🅿️";
  } else if (
    message.includes("laundry") ||
    message.includes("dry clean") ||
    message.includes("washing")
  ) {
    return "Yes, we have full laundry and dry cleaning services! Same-day service is available if you bring items before 9 AM. Just dial '3' from your room phone for housekeeping, and they'll take care of everything for you. 🧺";
  } else if (
    message.includes("offer") ||
    message.includes("discount") ||
    message.includes("promo") ||
    message.includes("deal") ||
    message.includes("special")
  ) {
    return "We have some wonderful offers right now! 🎉 Our most popular is 20% off for stays of 3 nights or more. We also have seasonal packages and romance packages. For the very latest deals and availability, our reservations team would be thrilled to assist you!";
  } else if (
    message.includes("price") ||
    message.includes("cost") ||
    message.includes("rate") ||
    message.includes("how much")
  ) {
    return "Our rooms start from $200 per night for our standard rooms, but rates vary by season and room type. For the most accurate pricing and to check what specials might be available for your dates, I'd recommend speaking with our reservations team. They can find you the perfect option! 💫";
  } else if (
    message.includes("book") ||
    message.includes("reservation") ||
    message.includes("reserve") ||
    message.includes("availability")
  ) {
    return "I'd be delighted to help you with a reservation! 🏨 To ensure you get the best available rate and the perfect room for your needs, our reservations specialists would love to assist you. They can check real-time availability and handle any special requests. Shall I connect you?";
  } else if (
    message.includes("service") ||
    message.includes("provide") ||
    message.includes("offer") ||
    message.includes("amenity") ||
    message.includes("facility")
  ) {
    return "We offer quite an extensive range of services! Beyond our luxurious rooms, we have multiple dining options, a stunning rooftop pool, full-service spa, 24-hour fitness center, business facilities, and personalized concierge service. Is there something specific you're interested in? 🌟";
  } else if (
    message.includes("hi") ||
    message.includes("hello") ||
    message.includes("hey") ||
    message === "hii"
  ) {
    return "Hello there! 🏨 Welcome to Grand Supreme Hotel! I'm Alex, your virtual concierge. It's lovely to meet you! How can I assist with your stay today? Feel free to ask about our rooms, amenities, or anything else you're curious about!";
  } else if (message.includes("check in") || message.includes("check-in")) {
    return "Our standard check-in time is 3:00 PM, but if you arrive early, we'd be happy to store your luggage and notify you the moment your room is ready. We also offer guaranteed early check-in when booked in advance! 🕒";
  } else if (message.includes("check out") || message.includes("check-out")) {
    return "Check-out is at 12:00 PM, but we can often arrange late check-out until 2:00 PM based on availability. Just ask at the front desk during your stay, and they'll do their best to accommodate you!";
  } else if (message.includes("pool") || message.includes("swim")) {
    return "Our rooftop infinity pool is absolutely stunning! 🌊 It offers panoramic city views and is heated year-round. We have comfortable loungers, poolside service, and it's open from 6 AM to 10 PM. Perfect for a relaxing dip after exploring the city!";
  } else if (
    message.includes("spa") ||
    message.includes("massage") ||
    message.includes("treatment")
  ) {
    return "Our world-class spa is a true sanctuary! 💆‍♀️ We offer massages, facials, body treatments, and more. I'd highly recommend booking in advance as our therapists get quite busy. Would you like me to check availability for any particular treatment?";
  } else if (
    message.includes("pet") ||
    message.includes("dog") ||
    message.includes("cat")
  ) {
    return "We're pet-friendly! 🐾 We welcome small pets under 15kg for a one-time $75 cleaning fee. We even provide pet beds, bowls, and treats! Just let us know you're bringing a furry friend when you make your reservation.";
  }

  // Default friendly response
  else {
    return `Thanks for your message! 🌟 I'm Alex from Grand Supreme Hotel. I'd love to help you with "${userMessage}" - could you tell me a bit more about what you're looking for? Or feel free to ask about our rooms, amenities, or special offers!`;
  }
}

// Send WhatsApp message via Twilio - FIXED VERSION
async function sendMessage(to, message) {
  try {
    if (!message || message.trim().length === 0) {
      console.log("⚠️ Attempted to send empty message");
      return false;
    }

    let cleanMessage = cleanResponse(message);

    if (!cleanMessage || cleanMessage.length === 0) {
      console.log("⚠️ Message empty after cleaning");
      return false;
    }

    console.log("📤 Sending message to:", to);
    console.log("Message:", cleanMessage);

    const result = await twilioClient.messages.create({
      from: process.env.TWILIO_WHATSAPP_NUMBER,
      to,
      body: cleanMessage,
    });

    console.log("✅ Message sent successfully, SID:", result.sid);
    return true;
  } catch (error) {
    console.error("❌ Error sending message via Twilio:", error.message);
    return false;
  }
}

// Twilio webhook endpoint - COMPLETELY FIXED
app.post("/webhook", async (req, res) => {
  let from, message;

  try {
    from = req.body.From;
    message = req.body.Body?.trim();

    console.log("\n=== NEW WHATSAPP MESSAGE ===");
    console.log("From:", from);
    console.log("Body:", message);

    if (!message || message.length === 0) {
      console.log("Empty message received, ignoring");
      return res.send("<Response></Response>");
    }

    // Send immediate empty response to Twilio
    res.set("Content-Type", "text/xml");
    res.send("<Response></Response>");

    // Ignore "OK" messages from user
    if (message.toUpperCase() === "OK") {
      console.log("User sent 'OK', ignoring");
      return;
    }

    const business = await getBusinessByNumber(from);
    if (!business) {
      console.log("Business not found for number");
      const response =
        "Hello there! 🏨 Welcome to Grand Supreme Hotel! I'm Alex, your virtual concierge. How can I assist you with your stay today?";
      await sendMessage(from, response);
      return;
    }

    console.log("Business found:", business.name);

    const state = userStates.get(from) || { step: null, tempData: {} };

    // Step 1 - collect name
    if (state.step === "collect_name") {
      if (message.length < 2) {
        await sendMessage(
          from,
          "I'd love to get you the best assistance! Could you please share your full name with me? 📝"
        );
        return;
      }
      state.tempData.name = message;
      state.step = "collect_phone";
      userStates.set(from, state);
      await sendMessage(
        from,
        `Lovely to meet you, ${message}! 📞 What's the best phone number to reach you at?`
      );
      return;
    }

    // Step 2 - collect phone
    if (state.step === "collect_phone") {
      const phoneRegex = /^[+]?[0-9\s\-\(\)]{10,}$/;
      if (!phoneRegex.test(message)) {
        await sendMessage(
          from,
          "To make sure we can reach you properly, could you share a valid phone number with country code? (e.g., +919876543210) 📱"
        );
        return;
      }

      state.tempData.phone = message;
      userStates.delete(from);

      try {
        if (business.leadSheetId) {
          await appendRow(business.leadSheetId, "Sheet1!A:C", [
            state.tempData.name,
            state.tempData.phone,
            new Date().toISOString(),
          ]);
          console.log("✅ Lead saved to Google Sheets");
        }

        await sendMessage(
          from,
          `Perfect, ${state.tempData.name}! ✅\n\nThank you so much for your interest in Grand Supreme Hotel! Our team will contact you at ${state.tempData.phone} within the next few hours to discuss your needs.\n\nFor immediate assistance, feel free to call us directly at +1 (555) 5000.\n\nWe can't wait to welcome you! 🏨`
        );
      } catch (sheetError) {
        console.error("Error saving to sheet:", sheetError);
        await sendMessage(
          from,
          `Thank you ${state.tempData.name}! We've received your information and will contact you at ${state.tempData.phone} very soon. If you need immediate help, our team is available at +1 (555) 5000. 📞`
        );
      }
      return;
    }

    // Trigger lead capture flow
    const leadTriggers = [
      "contact",
      "quote",
      "buy",
      "booking",
      "reservation",
      "price",
      "cost",
      "book",
      "enquiry",
      "availability",
      "reserve",
    ];
    if (
      leadTriggers.some((trigger) => message.toLowerCase().includes(trigger))
    ) {
      userStates.set(from, { step: "collect_name", tempData: {} });
      await sendMessage(
        from,
        "I'd be delighted to help you with that! 🏨 To get you the very best rates and check real-time availability, may I start with your name please?"
      );
      return;
    }

    // Help command
    if (message.toLowerCase().includes("help")) {
      await sendMessage(
        from,
        "🏨 *Grand Supreme Hotel Concierge* 🏨\n\n" +
          "Hello! I'm Alex, your virtual concierge. I can help you with:\n\n" +
          "• 🛏️ Room types & pricing\n" +
          "• 💫 Special offers & packages\n" +
          "• 🗓️ Reservation inquiries\n" +
          "• 🍽️ Dining options & hours\n" +
          "• 🏊 Amenities & facilities\n" +
          "• 📍 Location & transportation\n" +
          "• 🐾 Pet policies\n" +
          "• 💼 Business services\n\n" +
          "What would you like to know about? Or just say 'booking' to check availability! 🌟"
      );
      return;
    }

    // Stop command to clear state
    if (
      message.toLowerCase().includes("stop") ||
      message.toLowerCase().includes("cancel")
    ) {
      userStates.delete(from);
      await sendMessage(
        from,
        "No problem! I've reset our conversation. How can I assist you today? 🔄"
      );
      return;
    }

    // Generate AI reply
    console.log("🔄 Generating AI response...");
    const aiResponse = await generateAIResponse(message, business);
    console.log("🤖 AI Response:", aiResponse);

    // Send the AI response
    const sent = await sendMessage(from, aiResponse);
    if (!sent) {
      console.log("Failed to send message, using fallback");
      const fallback = getIntelligentResponse(message);
      await sendMessage(from, fallback);
    }
  } catch (err) {
    console.error("❌ Error in webhook:", err);
    // Try to send error message if we have the 'from' number
    if (from) {
      try {
        await sendMessage(
          from,
          "I apologize, but I'm experiencing some technical difficulties. Please try again in a moment or call us at +1 (555) 5000 for immediate assistance."
        );
      } catch (e) {
        console.error("Couldn't even send error message:", e);
      }
    }
  }
});

// Health check endpoint
app.get("/health", (req, res) => {
  res.json({
    status: "OK",
    timestamp: new Date().toISOString(),
    service: "WhatsApp AI Hotel Concierge",
    version: "Direct API Edition",
    gemini_model: "gemini-pro (free)",
  });
});

// Root route
app.get("/", (req, res) => {
  res.send(`
    <html>
      <head>
        <title>WhatsApp AI Hotel Concierge</title>
        <style>
          body { font-family: Arial, sans-serif; margin: 40px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; }
          .container { max-width: 800px; margin: 0 auto; background: rgba(255,255,255,0.95); padding: 30px; border-radius: 15px; box-shadow: 0 10px 30px rgba(0,0,0,0.3); color: #333; }
          .status { padding: 15px; background: #e8f5e8; border-radius: 8px; border-left: 4px solid #4CAF50; }
          .info { margin: 20px 0; padding: 15px; background: #e3f2fd; border-radius: 8px; }
          .feature { background: #fff3cd; padding: 10px; margin: 5px 0; border-radius: 5px; border-left: 4px solid #FFC107; }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>🏨 WhatsApp AI Hotel Concierge</h1>
          <div class="status">
            <p><strong>Status:</strong> Server is running successfully! ✅</p>
            <p><strong>Port:</strong> ${process.env.PORT || 3000}</p>
            <p><strong>AI Model:</strong> Gemini Pro (Free) 🚀</p>
          </div>
          <div class="info">
            <p><strong>Features:</strong></p>
            <div class="feature">🤖 Direct Gemini API integration</div>
            <div class="feature">💬 100% AI-generated natural responses</div>
            <div class="feature">📊 Dynamic FAQ integration</div>
            <div class="feature">📝 Automatic lead capture</div>
            <div class="feature">✅ Guaranteed message delivery</div>
            <div class="feature">🌟 Professional concierge experience</div>
          </div>
          <p>Check <a href="/health">/health</a> for detailed status</p>
        </div>
      </body>
    </html>
  `);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n✨ WhatsApp AI Hotel Concierge running on port ${PORT}...`);
  console.log(`📍 Health check: http://localhost:${PORT}/health`);
  console.log(`🤖 Using: Direct Gemini API (Free gemini-pro model)`);
  console.log(`💬 Ready for natural conversations!\n`);
});
