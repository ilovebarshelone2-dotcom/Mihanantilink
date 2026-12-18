console.log("Mahin AntiLink is starting...");

if (!process.env.RUBIKA_TOKEN) {
  console.error("RUBIKA_TOKEN is missing!");
  process.exit(1);
}

console.log("Mahin AntiLink is ready.");
