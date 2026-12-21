import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env file manually in Node without external dependencies
try {
    const envPath = path.resolve(__dirname, '../.env');
    if (fs.existsSync(envPath)) {
        const envLines = fs.readFileSync(envPath, 'utf-8').split('\n');
        for (const line of envLines) {
            const parts = line.split('=');
            if (parts.length >= 2) {
                const key = parts[0].trim();
                const value = parts.slice(1).join('=').trim().replace(/^['"]|['"]$/g, '');
                process.env[key] = value;
            }
        }
    }
} catch (err) {
    console.warn("Could not read .env file:", err.message);
}

const apiKey = process.env.VITE_GEMINI_API_KEY || process.env.GEMINI_API_KEY || "";

async function testModel(apiVersion, model) {
    const url = `https://generativelanguage.googleapis.com/${apiVersion}/models/${model}:generateContent?key=${apiKey}`;
    try {
        const response = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                contents: [{ role: "user", parts: [{ text: "Hello, respond with exactly 'OK' if you receive this." }] }]
            })
        });

        const data = await response.json();
        if (response.ok) {
            console.log(`[Success] API: ${apiVersion}, Model: ${model}. Response: ${data.candidates?.[0]?.content?.parts?.[0]?.text?.trim()}`);
            return true;
        } else {
            console.log(`[Fail] API: ${apiVersion}, Model: ${model}. Status: ${response.status}. Error:`, JSON.stringify(data.error));
            return false;
        }
    } catch (err) {
        console.log(`[Error] API: ${apiVersion}, Model: ${model}. Exception: ${err.message}`);
        return false;
    }
}

async function runTests() {
    console.log("Starting Gemini API Connection and Model compatibility tests...");
    
    // Test v1 endpoint models
    await testModel("v1", "gemini-2.5-flash");
    await testModel("v1", "gemini-2.0-flash");
    await testModel("v1", "gemini-1.5-flash");
    await testModel("v1", "gemini-1.5-flash-latest");

    console.log("\nTesting v1beta endpoint models...");
    // Test v1beta endpoint models
    await testModel("v1beta", "gemini-2.5-flash");
    await testModel("v1beta", "gemini-2.0-flash");
    await testModel("v1beta", "gemini-1.5-flash");
}

runTests();
