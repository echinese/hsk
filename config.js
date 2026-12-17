// Settings Jin can change without touching the app code.
window.APP_CONFIG = {
  // Kit (ConvertKit) form ID. Empty = the email prompt is not shown at all.
  KIT_FORM_ID: "10347278",
  // true = learners must leave an email before reviewing; false = they can choose "Not now".
  EMAIL_REQUIRED: false,
  // Link to the study group (Telegram / Discord / WhatsApp ...). Empty = hide the button.
  COMMUNITY_URL: "",
  // Link to the HSK 1 vocabulary guide on Etsy.
  BOOK_URL: "https://effortlesschinese.etsy.com",
  // WeChat QR image for the study group (e.g. "img/wechat-qr.png"). Empty = hide it.
  WECHAT_QR: "img/wechat-qr.jpg",
  // Small line under the QR, e.g. "Add me and say HSK — I'll invite you to the group."
  WECHAT_NOTE: "Add me and say \"HSK\" — I'll invite you to the study group.",
  // Email shown as "Contact me" in the footer. Empty = hide it.
  CONTACT_EMAIL: "effortless.chinese26@gmail.com",
  // Link to the YouTube channel.
  CHANNEL_URL: "",
  // How many cards one review session shows at most.
  SESSION_SIZE: 20,
  // Target retention for FSRS (0.9 = remember 90%).
  RETENTION: 0.9,
};
