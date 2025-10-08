require("dotenv").config();
const { GoogleGenerativeAI } = require("@google/generative-ai");

// Initialize the client with your API key from the .env file
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

async function listModels() {
  try {
    console.log("Fetching available models...");

    const models = await genAI.listModels();
    let modelFound = false;

    for await (const m of models) {
      if (m.supportedGenerationMethods.includes("generateContent")) {
        console.log("--------------------");
        console.log("Model name:", m.name);
        console.log("Display name:", m.displayName);
        console.log("Description:", m.description);
        modelFound = true;
      }
    }

    if (!modelFound) {
      console.log(
        "\n❌ No models supporting 'generateContent' were found for this API key."
      );
      console.log(
        "This strongly indicates a project configuration, permissions, or region issue."
      );
    } else {
      console.log(
        "\n✅ Found usable models. Please use one of the 'Model name' values from the list above in your code."
      );
    }
  } catch (error) {
    console.error(
      "\n❌ An error occurred while fetching models:",
      error.message
    );
    console.log(
      "\nThis error often means the Vertex AI API is not enabled correctly or there is a billing/permissions issue with the project."
    );
  }
}

listModels();
