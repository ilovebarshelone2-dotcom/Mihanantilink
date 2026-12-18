
import fs from "node:fs";

const TOKEN = process.env.RUBIKA_TOKEN;
const API = `https://botapi.rubika.ir/v3/${TOKEN}`;

if (!TOKEN) throw new Error("RUBIKA_TOKEN is missing");

const DB_FILE = "./mahin-data.json";

let db = { groups: {}, offset: "" };

try {
  if (fs.existsSync(DB_FILE)) {
    db = { ...db, ...JSON.parse(fs.readFileSync(DB_FILE, "utf8")) };
  }
} catch (e) {
  console.error("Database read error:", e.message);
}

function save() {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function api(method, body = {}) {
  const response = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000)
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  return response.json();
}

function groupConfig(chatId) {
  if (!db.groups[chatId]) {
    db.groups[chatId] = {
      enabled: true,
      warnings: {},
      whitelist: []
    };
    save();
  }
  return db.groups[chatId];
}

function hasLink(text) {
  const patterns = [
    /https?:\/\/\S+/i,
    /www\.\S+/i,
    /\b[\w-]+\.(com|ir|net|org|io|info|me|co|app|site|xyz|shop|online)\b/i,
    /rubika\.ir/i,
    /t\.me\//i,
    /telegram\.me\//i,
    /instagram\.com/i,
    /youtube\.com/i,
    /youtu\.be/i,
    /discord\.gg/i,
    /bit\.ly/i,
    /tinyurl\.com/i
  ];

  return patterns.some(p => p.test(text));
}

async function send(chatId, text, replyId) {
  const body = { chat_id: chatId, text };

  if (replyId) {
    body.reply_to_message_id = replyId;
  }

  return api("sendMessage", body);
}

async function deleteMessage(chatId, messageId) {
  return api("deleteMessage", {
    chat_id: chatId,
    message_id: messageId
  });
}

async function isAdmin(chatId, userId) {
  try {
    const result = await api("getChatAdministrators", {
      chat_id: chatId
    });

    if (result.status !== "OK") return false;

    const admins = result.data?.administrators || [];
    return admins.some(a =>
      a.member_id === userId ||
      a.user_id === userId ||
      a.user?.user_id === userId
    );
  } catch (e) {
    console.error("Admin check failed:", e.message);
    return false;
  }
}

async function handleMessage(update) {
  if (update.type !== "NewMessage") return;

  const msg = update.new_message;
  if (!msg || msg.sender_type !== "User") return;

  const chatId = update.chat_id;
  const userId = msg.sender_id;
  const messageId = msg.message_id;
  const text = (msg.text || "").trim();

  if (!chatId || !userId || !messageId) return;

  console.log("Message received:", chatId, text);

  const cfg = groupConfig(chatId);
  const admin = await isAdmin(chatId, userId);

  if (text === "/start" || text === "مهین سلام") {
    await send(
      chatId,
      "سلام! 🌸\nمن مهین ضد لینک هستم.\nمدیریت و محافظت از گروه وظیفه منه.",
      messageId
    );
    return;
  }

  if (text === "/help") {
    await send(
      chatId,
      "🌸 راهنمای مهین ضد لینک\n\n/antilink_on فعال‌سازی\n/antilink_off غیرفعال‌سازی\n/stats آمار تخلفات\n/whitelist افزودن کاربر مجاز\n\nاین دستورات مخصوص مدیران گروه هستند.",
      messageId
    );
    return;
  }

  if (text === "/antilink_on") {
    if (!admin) return;
    cfg.enabled = true;
    save();
    await send(chatId, "✅ ضدلینک فعال شد.", messageId);
    return;
  }

  if (text === "/antilink_off") {
    if (!admin) return;
    cfg.enabled = false;
    save();
    await send(chatId, "🔕 ضدلینک غیرفعال شد.", messageId);
    return;
  }

  if (text === "/stats") {
    if (!admin) return;

    const total = Object.values(cfg.warnings)
      .reduce((a, b) => a + b, 0);

    await send(
      chatId,
      `📊 آمار مهین\nتعداد اخطارها: ${total}\nوضعیت ضدلینک: ${cfg.enabled ? "فعال" : "خاموش"}`,
      messageId
    );
    return;
  }

  if (text.startsWith("/whitelist ")) {
    if (!admin) return;

    const target = text.split(/\s+/)[1];

    if (!target) {
      await send(chatId, "شناسه کاربر را وارد کن.", messageId);
      return;
    }

    if (!cfg.whitelist.includes(target)) {
      cfg.whitelist.push(target);
      save();
    }

    await send(chatId, "✅ کاربر به لیست سفید اضافه شد.", messageId);
    return;
  }

  if (!cfg.enabled || admin || cfg.whitelist.includes(userId)) {
    return;
  }

  if (hasLink(text)) {
    try {
      await deleteMessage(chatId, messageId);

      cfg.warnings[userId] = (cfg.warnings[userId] || 0) + 1;
      save();

      await send(
        chatId,
        `⚠️ پیام لینک‌دار حذف شد.\nاخطار شما: ${cfg.warnings[userId]}`,
        null
      );

      console.log("Link deleted:", userId);

    } catch (e) {
      console.error("Delete failed:", e.message);
      await send(
        chatId,
        "⚠️ لینک شناسایی شد، اما حذف پیام انجام نشد. دسترسی مدیریتی ربات را بررسی کنید."
      );
    }
  }
}

async function start() {
  console.log("🌸 Mahin AntiLink starting...");

  while (true) {
    try {
      const result = await api("getUpdates", {
        offset_id: db.offset,
        limit: 20
      });

      if (result.status !== "OK") {
        console.error("Updates error:", result);
        await sleep(4000);
        continue;
      }

      const data = result.data || {};

      for (const update of data.updates || []) {
        try {
          await handleMessage(update);
        } catch (e) {
          console.error("Message handler error:", e.message);
        }
      }

      if (data.next_offset_id) {
        db.offset = data.next_offset_id;
        save();
      }

      await sleep(1200);

    } catch (e) {
      console.error("Polling error:", e.message);
      await sleep(5000);
    }
  }
}

start();
