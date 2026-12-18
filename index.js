
import fs from "node:fs";

const TOKEN = process.env.RUBIKA_TOKEN;
if (!TOKEN) throw new Error("RUBIKA_TOKEN is missing");

const API = `https://botapi.rubika.ir/v3/${TOKEN}`;
const DB_FILE = "./mahin-data.json";

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

let db = {
  offset: "",
  groups: {},
  privateChats: {}
};

try {
  if (fs.existsSync(DB_FILE)) {
    const old = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    db = {
      ...db,
      ...old,
      groups: old.groups || {},
      privateChats: old.privateChats || {}
    };
  }
} catch (error) {
  console.error("Database error:", error.message);
}

function save() {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function config(chatId) {
  if (!db.groups[chatId]) {
    db.groups[chatId] = {
      enabled: true,
      filtersEnabled: true,
      maxWarnings: 5,
      warnings: {},
      whitelist: [],
      bannedWords: [],
      welcome: true,
      welcomeText: "🌸 به گروه خوش آمدی!\nلطفاً قوانین گروه را رعایت کن.",
      rules: "🌸 لطفاً به اعضا احترام بگذارید و از ارسال لینک تبلیغاتی خودداری کنید.",
      stats: {
        deletedLinks: 0,
        deletedSpam: 0,
        deletedWords: 0,
        bans: 0
      },
      recentMessages: {}
    };
    save();
  }

  return db.groups[chatId];
}

async function api(method, body = {}) {
  const response = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000)
  });

  const result = await response.json();

  if (!response.ok || result.status !== "OK") {
    throw new Error(
      `${method}: ${result.status || response.status} - ${result.status_det || JSON.stringify(result)}`
    );
  }

  return result.data || {};
}

async function send(chatId, text, replyId = null, keypad = false) {
  const body = { chat_id: chatId, text };

  if (replyId) body.reply_to_message_id = replyId;

  if (keypad) {
    body.chat_keypad = {
      rows: [
        {
          buttons: [
            { button_text: "📖 راهنما", id: "راهنما", type: "Simple" },
            { button_text: "📊 آمار", id: "آمار", type: "Simple" }
          ]
        },
        {
          buttons: [
            { button_text: "🛡️ وضعیت ضدلینک", id: "وضعیت", type: "Simple" },
            { button_text: "⚙️ تنظیمات", id: "تنظیمات", type: "Simple" }
          ]
        }
      ],
      resize_keyboard: true,
      on_time_keyboard: false
    };
  }

  return api("sendMessage", body);
}

async function deleteMessage(chatId, messageId) {
  return api("deleteMessage", {
    chat_id: chatId,
    message_id: messageId
  });
}

async function banUser(chatId, userId) {
  return api("banChatMember", {
    chat_id: chatId,
    user_id: userId
  });
}

async function getAdmins(chatId) {
  const result = await api("getChatAdministrators", {
    chat_id: chatId
  });

  return result.administrators || [];
}

async function isAdmin(chatId, userId) {
  try {
    const admins = await getAdmins(chatId);

    return admins.some(admin => {
      const id =
        admin.user_id ||
        admin.member_id ||
        admin.user?.user_id;

      return id === userId;
    });
  } catch (error) {
    console.error("Admin check failed:", error.message);
    return false;
  }
}

function containsLink(text) {
  const patterns = [
    /https?:\/\/\S+/i,
    /www\.\S+/i,
    /\b[\w-]+\.(com|ir|net|org|io|info|me|co|app|site|xyz|shop|online|dev|pro)\b/i,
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

  return patterns.some(pattern => pattern.test(text));
}

function addWarning(cfg, userId) {
  cfg.warnings[userId] = (cfg.warnings[userId] || 0) + 1;
  save();
  return cfg.warnings[userId];
}

async function notifyAdmins(chatId, text) {
  try {
    const admins = await getAdmins(chatId);

    for (const admin of admins) {
      const userId =
        admin.user_id ||
        admin.member_id ||
        admin.user?.user_id;

      const privateChat = db.privateChats[userId];

      if (userId && privateChat) {
        try {
          await send(privateChat, text);
        } catch (error) {
          console.error("Private notification failed:", error.message);
        }
      }
    }
  } catch (error) {
    console.error("Admin notification failed:", error.message);
  }
}

async function report(chatId, text) {
  try {
    await send(chatId, text);
  } catch (error) {
    console.error("Group report failed:", error.message);
  }

  await notifyAdmins(chatId, "📋 گزارش مهین\n\n" + text);
}

function helpText() {
  return `🌸 راهنمای جامع مهین ضد لینک

🛡️ مدیریت ضدلینک

ضدلینک روشن
فعال کردن ضدلینک

ضدلینک خاموش
خاموش کردن ضدلینک


⚠️ مدیریت اخطار

تنظیم اخطار ۵
تعیین سقف اخطار

صفر اخطار شناسه
صفر کردن اخطار کاربر


👥 مدیریت کاربران

افزودن مجاز شناسه
افزودن کاربر به لیست مجاز

حذف مجاز شناسه
حذف کاربر از لیست مجاز


📊 گزارش و آمار

آمار
نمایش آمار تخلفات

وضعیت
نمایش وضعیت گروه


🔎 فیلترها

فیلتر روشن
فعال کردن فیلتر پیام تکراری و کلمات ممنوعه

فیلتر خاموش
خاموش کردن فیلترهای اضافی

افزودن کلمه کلمه‌ممنوعه
افزودن کلمه ممنوعه

حذف کلمه کلمه‌ممنوعه
حذف کلمه ممنوعه


👋 خوشامدگویی

خوشامد روشن
فعال کردن خوشامدگویی

خوشامد خاموش
خاموش کردن خوشامدگویی

تنظیم خوشامد متن
تغییر متن خوشامدگویی


📜 قوانین گروه

قوانین
نمایش قوانین

تنظیم قوانین متن
تغییر قوانین گروه


⚙️ سایر دستورات

شروع
نمایش منوی اصلی

منو
نمایش منوی مهین

تنظیمات
نمایش تنظیمات گروه

راهنما
نمایش همین راهنما


تمام دستورات مدیریتی فقط برای مدیران گروه هستند.

🌸 سقف پیش‌فرض اخطار: ۵`;
}

async function showStats(chatId, cfg) {
  const totalWarnings = Object.values(cfg.warnings)
    .reduce((sum, value) => sum + value, 0);

  const topUsers = Object.entries(cfg.warnings)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  let topText = "هیچ تخلفی ثبت نشده است.";

  if (topUsers.length) {
    topText = topUsers
      .map((item, index) =>
        `${index + 1}. ${item[0]} : ${item[1]} اخطار`
      )
      .join("\n");
  }

  await send(chatId, `📊 آمار مهین ضد لینک

🔗 لینک‌های حذف‌شده: ${cfg.stats.deletedLinks}
🔁 پیام‌های تکراری حذف‌شده: ${cfg.stats.deletedSpam}
🚫 کلمات ممنوعه حذف‌شده: ${cfg.stats.deletedWords}
⛔ تعداد مسدودسازی‌ها: ${cfg.stats.bans}

⚠️ مجموع اخطارها: ${totalWarnings}
👥 کاربران لیست سفید: ${cfg.whitelist.length}
🔢 سقف اخطار: ${cfg.maxWarnings}

🏆 کاربران پرتخلف:
${topText}`);
}

async function settings(chatId, cfg) {
  await send(chatId, `⚙️ تنظیمات مهین

🛡️ ضدلینک: ${cfg.enabled ? "فعال" : "خاموش"}
🔎 فیلترهای اضافی: ${cfg.filtersEnabled ? "فعال" : "خاموش"}
👋 خوشامدگویی: ${cfg.welcome ? "فعال" : "خاموش"}
⚠️ سقف اخطار: ${cfg.maxWarnings}
👥 لیست سفید: ${cfg.whitelist.length} نفر
🚫 کلمات ممنوعه: ${cfg.bannedWords.length}

برای تغییر تنظیمات از دستورهای راهنما استفاده کن.`);
}

async function warnUser(chatId, userId, cfg, reason) {
  const count = addWarning(cfg, userId);

  await report(
    chatId,
    `⚠️ تخلف ثبت شد

👤 شناسه کاربر: ${userId}
📌 علت: ${reason}
🔢 اخطار: ${count} از ${cfg.maxWarnings}`
  );

  if (count >= cfg.maxWarnings) {
    try {
      await banUser(chatId, userId);

      cfg.stats.bans++;
      save();

      await report(
        chatId,
        `⛔ کاربر به سقف اخطار رسید و درخواست مسدودسازی او با موفقیت انجام شد.\nشناسه: ${userId}`
      );
    } catch (error) {
      console.error("Ban failed:", error.message);

      await report(
        chatId,
        `⚠️ کاربر به سقف اخطار رسید، اما مسدودسازی انجام نشد.\nدسترسی مدیریتی ربات را بررسی کنید.\nشناسه: ${userId}`
      );
    }
  }
}

function normalizeText(text) {
  return text
    .trim()
    .replace(/^\/+/, "")
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/\s+/g, " ");
}

function toEnglishDigits(text) {
  return text
    .replace(/[۰-۹]/g, digit => "۰۱۲۳۴۵۶۷۸۹".indexOf(digit))
    .replace(/[٠-٩]/g, digit => "٠١٢٣٤٥٦٧٨٩".indexOf(digit));
}

function parseCommand(text) {
  const normalized = normalizeText(text);

  const commands = [
    ["تنظیم قوانین متن", "setrules"],
    ["تنظیم خوشامد متن", "setwelcome"],
    ["افزودن کلمه", "word_add"],
    ["حذف کلمه", "word_del"],
    ["افزودن مجاز", "whitelist_add"],
    ["حذف مجاز", "whitelist_del"],
    ["تنظیم اخطار", "setwarn"],
    ["صفر اخطار", "resetwarn"],
    ["ضدلینک روشن", "antilink_on"],
    ["ضدلینک خاموش", "antilink_off"],
    ["فیلتر روشن", "filter_on"],
    ["فیلتر خاموش", "filter_off"],
    ["خوشامد روشن", "welcome_on"],
    ["خوشامد خاموش", "welcome_off"],
    ["تنظیمات", "settings"],
    ["وضعیت", "status"],
    ["آمار", "stats"],
    ["قوانین", "rules"],
    ["راهنما", "help"],
    ["منو", "menu"],
    ["شروع", "start"]
  ];

  for (const [phrase, command] of commands) {
    if (
      normalized === phrase ||
      normalized.startsWith(phrase + " ")
    ) {
      return {
        command,
        args: normalized.slice(phrase.length).trim()
      };
    }
  }

  return {
    command: "",
    args: ""
  };
}

async function handleCommand(chatId, userId, text, messageId, privateChat = false) {
  const parsed = parseCommand(text);
  const command = parsed.command;
  const args = parsed.args;
  const cfg = privateChat ? null : config(chatId);

  if (!command) return false;

  if (privateChat) {
    if (command === "start" || command === "help") {
      db.privateChats[userId] = chatId;
      save();

      await send(
        chatId,
        "🌸 مهین ضد لینک آماده خدمت‌رسانی است.\nبرای دریافت گزارش خصوصی، این گفت‌وگو را باز نگه دار."
      );
      return true;
    }

    return false;
  }

  if (command === "start" || command === "menu") {
    await send(chatId, "🌸 به مهین ضد لینک خوش آمدی.\nمنوی اصلی:", messageId, true);
    return true;
  }

  if (command === "help") {
    await send(chatId, helpText(), messageId);
    return true;
  }

  if (command === "rules") {
    await send(chatId, "📜 قوانین گروه\n\n" + cfg.rules, messageId);
    return true;
  }

  const admin = await isAdmin(chatId, userId);

  if (command === "stats") {
    if (!admin) return true;
    await showStats(chatId, cfg);
    return true;
  }

  if (command === "status") {
    if (!admin) return true;

    await send(
      chatId,
      `🌸 وضعیت مهین

ضدلینک: ${cfg.enabled ? "فعال" : "خاموش"}
فیلترهای اضافی: ${cfg.filtersEnabled ? "فعال" : "خاموش"}
خوشامدگویی: ${cfg.welcome ? "فعال" : "خاموش"}
سقف اخطار: ${cfg.maxWarnings}`,
      messageId
    );
    return true;
  }

  if (command === "settings") {
    if (!admin) return true;
    await settings(chatId, cfg);
    return true;
  }

  if (!admin) return false;

  if (command === "antilink_on") {
    cfg.enabled = true;
    save();
    await send(chatId, "✅ ضدلینک فعال شد.", messageId);
    return true;
  }

  if (command === "antilink_off") {
    cfg.enabled = false;
    save();
    await send(chatId, "🔕 ضدلینک خاموش شد.", messageId);
    return true;
  }

  if (command === "setwarn") {
    const number = Number(toEnglishDigits(args));

    if (!Number.isInteger(number) || number < 1 || number > 100) {
      await send(chatId, "عدد باید بین ۱ تا ۱۰۰ باشد.\nمثال: تنظیم اخطار ۵", messageId);
      return true;
    }

    cfg.maxWarnings = number;
    save();

    await send(chatId, `✅ سقف اخطار به ${number} تغییر کرد.`, messageId);
    return true;
  }

  if (command === "resetwarn") {
    const target = args;

    if (!target) {
      await send(chatId, "شناسه کاربر را وارد کن.\nمثال: صفر اخطار شناسه", messageId);
      return true;
    }

    cfg.warnings[target] = 0;
    save();

    await send(chatId, "✅ اخطارهای کاربر صفر شد.", messageId);
    return true;
  }

  if (command === "whitelist_add") {
    const target = args;

    if (!target) {
      await send(chatId, "شناسه کاربر را وارد کن.", messageId);
      return true;
    }

    if (!cfg.whitelist.includes(target)) {
      cfg.whitelist.push(target);
    }

    save();
    await send(chatId, "✅ کاربر به لیست مجاز اضافه شد.", messageId);
    return true;
  }

  if (command === "whitelist_del") {
    const target = args;

    if (!target) {
      await send(chatId, "شناسه کاربر را وارد کن.", messageId);
      return true;
    }

    cfg.whitelist = cfg.whitelist.filter(id => id !== target);
    save();

    await send(chatId, "✅ کاربر از لیست مجاز حذف شد.", messageId);
    return true;
  }

  if (command === "filter_on") {
    cfg.filtersEnabled = true;
    save();
    await send(chatId, "✅ فیلترهای اضافی فعال شدند.", messageId);
    return true;
  }

  if (command === "filter_off") {
    cfg.filtersEnabled = false;
    save();
    await send(chatId, "🔕 فیلترهای اضافی خاموش شدند.", messageId);
    return true;
  }

  if (command === "word_add") {
    const word = args.trim();

    if (!word) {
      await send(chatId, "کلمه موردنظر را وارد کن.", messageId);
      return true;
    }

    if (!cfg.bannedWords.includes(word)) {
      cfg.bannedWords.push(word);
    }

    save();
    await send(chatId, "✅ کلمه به فهرست ممنوعه اضافه شد.", messageId);
    return true;
  }

  if (command === "word_del") {
    const word = args.trim();

    if (!word) {
      await send(chatId, "کلمه موردنظر را وارد کن.", messageId);
      return true;
    }

    cfg.bannedWords = cfg.bannedWords.filter(item => item !== word);
    save();

    await send(chatId, "✅ کلمه از فهرست ممنوعه حذف شد.", messageId);
    return true;
  }

  if (command === "welcome_on") {
    cfg.welcome = true;
    save();
    await send(chatId, "✅ خوشامدگویی فعال شد.", messageId);
    return true;
  }

  if (command === "welcome_off") {
    cfg.welcome = false;
    save();
    await send(chatId, "🔕 خوشامدگویی خاموش شد.", messageId);
    return true;
  }

  if (command === "setwelcome") {
    const welcomeText = args.trim();

    if (!welcomeText) {
      await send(chatId, "متن خوشامدگویی را وارد کن.", messageId);
      return true;
    }

    cfg.welcomeText = welcomeText;
    save();

    await send(chatId, "✅ متن خوشامدگویی تغییر کرد.", messageId);
    return true;
  }

  if (command === "setrules") {
    const rules = args.trim();

    if (!rules) {
      await send(chatId, "قوانین جدید را وارد کن.", messageId);
      return true;
    }

    cfg.rules = rules;
    save();

    await send(chatId, "✅ قوانین گروه تغییر کرد.", messageId);
    return true;
  }

  return false;
}

async function handleMessage(update) {
  const chatId = update.chat_id;
  const msg = update.new_message;

  if (!msg) return;

  const userId = msg.sender_id;
  const messageId = msg.message_id;
  const text = (msg.text || "").trim();

  if (!userId || !messageId) return;
  if (msg.sender_type !== "User") return;

  const privateChat = String(chatId || "").startsWith("b0");

  if (privateChat) {
    await handleCommand(chatId, userId, text, messageId, true);
    return;
  }

  if (!chatId) return;

  console.log("Message received:", chatId, text);

  const joined = msg.new_chat_members || msg.new_members || [];

  if (joined.length) {
    const cfg = config(chatId);

    if (cfg.welcome) {
      for (const member of joined) {
        const name = member.first_name || member.username || "دوست جدید";
        await send(chatId, cfg.welcomeText.replace("{name}", name));
      }
    }

    return;
  }

  const handled = await handleCommand(
    chatId,
    userId,
    text,
    messageId
  );

  if (handled) return;

  const cfg = config(chatId);
  const admin = await isAdmin(chatId, userId);

  if (admin || cfg.whitelist.includes(userId)) return;

  if (cfg.enabled && containsLink(text)) {
    try {
      await deleteMessage(chatId, messageId);

      cfg.stats.deletedLinks++;
      save();

      await warnUser(chatId, userId, cfg, "ارسال لینک");
      console.log("Link deleted:", userId);
    } catch (error) {
      console.error("Link deletion failed:", error.message);

      await report(
        chatId,
        "⚠️ لینک شناسایی شد اما حذف پیام انجام نشد. دسترسی حذف پیام ربات را بررسی کنید."
      );
    }

    return;
  }

  if (!cfg.filtersEnabled || !text) return;

  const lowerText = text.toLowerCase();

  const bannedWord = cfg.bannedWords.find(word =>
    lowerText.includes(word.toLowerCase())
  );

  if (bannedWord) {
    try {
      await deleteMessage(chatId, messageId);

      cfg.stats.deletedWords++;
      save();

      await warnUser(chatId, userId, cfg, "استفاده از کلمه ممنوعه");
    } catch (error) {
      console.error("Word filter failed:", error.message);
    }

    return;
  }

  const now = Date.now();
  const previous = cfg.recentMessages[userId];

  if (
    previous &&
    previous.text === text &&
    now - previous.time < 30000
  ) {
    try {
      await deleteMessage(chatId, messageId);

      cfg.stats.deletedSpam++;
      save();

      await warnUser(chatId, userId, cfg, "ارسال پیام تکراری");
    } catch (error) {
      console.error("Spam filter failed:", error.message);
    }

    return;
  }

  cfg.recentMessages[userId] = {
    text,
    time: now
  };

  save();
}

async function start() {
  console.log("🌸 مهین ضد لینک راه‌اندازی شد.");

  while (true) {
    try {
      const result = await api("getUpdates", {
        offset_id: db.offset,
        limit: 20
      });

      for (const update of result.updates || []) {
        try {
          if (update.type === "NewMessage") {
            await handleMessage(update);
          }
        } catch (error) {
          console.error("Handler error:", error.message);
        }
      }

      if (result.next_offset_id) {
        db.offset = result.next_offset_id;
        save();
      }

      await sleep(1200);
    } catch (error) {
      console.error("Polling error:", error.message);
      await sleep(5000);
    }
  }
}

start();
