
const TOKEN = process.env.RUBIKA_TOKEN;

if (!TOKEN) {
  throw new Error("RUBIKA_TOKEN is missing");
}

const API = `https://botapi.rubika.ir/v3/${TOKEN}`;

async function callApi(method, body = {}) {
  const response = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  return response.json();
}

let offset = "";

async function startBot() {
  console.log("Mahin AntiLink started!");

  while (true) {
    try {
      const result = await callApi("getUpdates", {
        offset_id: offset,
        limit: 20
      });

      if (result.status !== "OK") {
        console.log("API error:", result);
        await new Promise(r => setTimeout(r, 5000));
        continue;
      }

      const data = result.data || {};
      const updates = data.updates || [];

      for (const update of updates) {
        console.log(
          "NEW RUBIKA UPDATE:",
          JSON.stringify(update)
        );
      }

      if (data.next_offset_id) {
        offset = data.next_offset_id;
      }

    } catch (error) {
      console.error("Polling error:", error.message);
      await new Promise(r => setTimeout(r, 5000));
    }
  }
}

startBot();
