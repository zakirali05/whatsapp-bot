require("dotenv").config();
const { GoogleGenerativeAI } = require("@google/generative-ai");

async function runTest() {
  // First, check if the API key is loaded correctly.
  if (!process.env.GEMINI_API_KEY) {
    console.error("❌ ERROR: GEMINI_API_KEY is not found in your .env file.");
    return;
  }
  console.log("✅ API Key loaded.");

  try {
    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

    // We will test with the most standard model, "gemini-pro".
    console.log("🔄 Accessing the gemini-pro model...");
    const model = genAI.getGenerativeModel({ model: "gemini-pro" });

    console.log("🔄 Sending a test prompt...");
    const result = await model.generateContent(
      "What is the capital of France?"
    );
    const response = await result.response;
    const text = response.text();

    console.log("✅ SUCCESS! The connection is working.");
    console.log("Response from Gemini:", text);
  } catch (error) {
    console.error(
      "❌ TEST FAILED. There is a problem with your project configuration or API key."
    );
    console.error("\n--- Full Error Details ---");
    console.error(error);
    console.error("--------------------------");
  }
}

runTest();
