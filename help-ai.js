(function () {
  if (document.getElementById("mardoAiBtn")) return;

  // Дараа нь Supabase Edge Function хаягаа энд тавина
  const MARDO_AI_ENDPOINT = "https://nuqpdgcjxufwvajqfdsm.supabase.co/functions/v1/mardo-assistant";

  // 1. Хөвөгч товч ба чат цонхны загвар (CSS)
  const style = document.createElement("style");
  style.textContent = `
    #mardoAiBtn {
      position: fixed; right: 20px; bottom: 20px; z-index: 9999;
      background: #1e3a8a; color: #fff; border: none; border-radius: 999px;
      padding: 10px 16px; font-size: 14px; font-weight: 600;
      box-shadow: 0 4px 14px rgba(0,0,0,0.2); cursor: pointer;
    }
    #mardoAiBtn:hover { background: #1d4ed8; }
    #mardoAiPanel {
      position: fixed; right: 20px; bottom: 72px; z-index: 9999;
      width: 340px; max-width: calc(100vw - 32px); height: 440px; max-height: calc(100vh - 100px);
      background: #fff; border: 1px solid #cbd5e1; border-radius: 12px;
      box-shadow: 0 10px 30px rgba(0,0,0,0.18); display: none; flex-direction: column; overflow: hidden;
      font-family: inherit;
    }
    #mardoAiPanel.open { display: flex; }
    .mardo-ai-head {
      background: #0f172a; color: #fff; padding: 10px 14px;
      display: flex; justify-content: space-between; align-items: center; font-size: 14px; font-weight: 600;
    }
    .mardo-ai-head button {
      background: transparent; color: #fff; border: none; font-size: 18px; cursor: pointer; line-height: 1;
    }
    .mardo-ai-quick {
      padding: 8px 10px; display: flex; flex-wrap: wrap; gap: 6px;
      background: #f8fafc; border-bottom: 1px solid #e2e8f0;
    }
    .mardo-ai-quick button {
      font-size: 11px; padding: 4px 8px; border-radius: 999px;
      border: 1px solid #cbd5e1; background: #fff; color: #0f172a; cursor: pointer;
    }
    .mardo-ai-quick button:hover { background: #eff6ff; border-color: #93c5fd; }
    #mardoAiMsgs {
      flex: 1; padding: 10px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px;
      font-size: 13px; background: #fff;
    }
    .mardo-msg { padding: 8px 10px; border-radius: 8px; max-width: 88%; line-height: 1.45; white-space: pre-wrap; }
    .mardo-msg.bot { background: #f1f5f9; color: #0f172a; align-self: flex-start; }
    .mardo-msg.user { background: #1d4ed8; color: #fff; align-self: flex-end; }
    .mardo-ai-note { font-size: 10.5px; color: #64748b; padding: 4px 10px; background: #f8fafc; border-top: 1px solid #e2e8f0; }
    .mardo-ai-foot { display: flex; gap: 6px; padding: 8px; border-top: 1px solid #e2e8f0; background: #fff; }
    #mardoAiInput {
      flex: 1; border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 8px; font-size: 13px; outline: none;
    }
    #mardoAiSend {
      background: #1d4ed8; color: #fff; border: none; border-radius: 6px; padding: 6px 12px;
      font-size: 13px; cursor: pointer; font-weight: 600;
    }
  `;
  document.head.appendChild(style);

  // 2. HTML бүтэц үүсгэх
  const btn = document.createElement("button");
  btn.id = "mardoAiBtn";
  btn.type = "button";
  btn.textContent = "Туслах AI";

  const panel = document.createElement("div");
  panel.id = "mardoAiPanel";
  panel.innerHTML = `
    <div class="mardo-ai-head">
      <span>Mardo Туслах</span>
      <button type="button" id="mardoAiClose" aria-label="Хаах">&times;</button>
    </div>
    <div class="mardo-ai-quick">
      <button type="button" data-q="Бараа хаана бүртгэх вэ?">Бараа хаана бүртгэх вэ?</button>
      <button type="button" data-q="Касс/банк яагаад хасах гарсан бэ?">Касс яагаад хасах байна?</button>
      <button type="button" data-q="Тулгаагүй гүйлгээг яаж хаах вэ?">Тулгаагүй гүйлгээ</button>
    </div>
    <div id="mardoAiMsgs">
      <div class="mardo-msg bot">Сайн байна уу! Апп-ын цэс, бүртгэлийн дараалал, зөрүү шалгах талаар асуугаарай.</div>
    </div>
    <div class="mardo-ai-note">AI зөвхөн зааварлана — гүйлгээ, үлдэгдэлд шууд өөрчлөлт хийхгүй.</div>
    <div class="mardo-ai-foot">
      <input id="mardoAiInput" type="text" placeholder="Асуултаа бичнэ үү..." />
      <button type="button" id="mardoAiSend">Илгээх</button>
    </div>
  `;

  document.body.appendChild(btn);
  document.body.appendChild(panel);

  const msgs = panel.querySelector("#mardoAiMsgs");
  const input = panel.querySelector("#mardoAiInput");
  const sendBtn = panel.querySelector("#mardoAiSend");

  btn.addEventListener("click", () => panel.classList.toggle("open"));
  panel.querySelector("#mardoAiClose").addEventListener("click", () => panel.classList.remove("open"));

  // 3. Одоогийн дэлгэцийн хураангуй контекст цуглуулах
  function collectPageContext() {
    const activeGroup = document.querySelector(".group-tab.active")?.textContent?.trim() || "";
    const activeSubTab = document.querySelector("#subTabsBar .active")?.textContent?.trim() || "";
    return {
      activeGroup,
      activeSubTab,
      url: location.pathname
    };
  }

  // 4. API холбогдоогүй эсвэл тасарсан үед ажиллах үнэгүй дүрмийн хариу
  function localFallbackReply(text) {
    const q = text.toLowerCase();
    if (q.includes("бараа") || q.includes("бүтээгдэхүүн")) {
      return "Бараа бүртгэх бол:\n1) Борлуулалт → 3. Бүтээгдэхүүн & Харилцагч эсвэл 4. Бараа материал & Үлдэгдэл таб руу орно.\n2) Барааны нэр, үлдэгдэл/үнээ бүртгэнэ.\n3) Үүний дараа 1-р таб дээр бараа сонгох цэсэд автоматаар гарч ирнэ.";
    }
    if (q.includes("салбар")) {
      return "Салбар нэмэх бол:\n1) Санхүү & Хаалт → 4. Эрх & Салбар (Админ) таб руу орно.\n2) Шинэ салбараа нэмж хадгална.";
    }
    if (q.includes("хасах") || q.includes("касс") || q.includes("банк")) {
      return "Касс/банк хасах гарсан бол ихэвчлэн эхний үлдэгдэл оруулаагүй эсвэл орлогын тулгалт хийгдээгүй байна.\nШалгах газар: Санхүү & Хаалт → 3. Касс & Банк болон 1. Дансны хуулга тулгалт.";
    }
    if (q.includes("тулга")) {
      return "Тулгаагүй гүйлгээг хаах бол:\n1) Санхүү & Хаалт → 1. Дансны хуулга тулгалт таб руу орно.\n2) Банкны хуулгатай тааруулан баталгаажуулна.";
    }
    if (q.includes("үүл") || q.includes("нөөц") || q.includes("сэргээ")) {
      return "Өгөгдөл үүлнээс татах эсвэл нөөцлөх бол дээд самбарын «Өгөгдөл / JSON» цэсийг нээнэ.";
    }
    return "Одоогоор би дараах сэдвээр шууд заавар өгч чадна:\n• Бараа / бүтээгдэхүүн бүртгэх\n• Салбар нэмэх\n• Касс/банк хасах гарсан шалтгаан\n• Тулгаагүй гүйлгээ шалгах\n• Өгөгдөл / JSON сэргээх";
  }

  function formatAiHtml(text) {
  const escaped = String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return escaped
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/\n/g, "<br>");
}

function addMsg(text, who) {
  const div = document.createElement("div");
  div.className = `mardo-msg ${who}`;
  if (who === "bot") {
    div.innerHTML = formatAiHtml(text);
  } else {
    div.textContent = text;
  }
  msgs.appendChild(div);
  msgs.scrollTop = msgs.scrollHeight;
}

  async function ask(text) {
    const q = text.trim();
    if (!q) return;
    addMsg(q, "user");
    input.value = "";

    if (!MARDO_AI_ENDPOINT) {
      addMsg(localFallbackReply(q), "bot");
      return;
    }

    try {
      const res = await fetch(MARDO_AI_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, context: collectPageContext() })
      });
      if (!res.ok) throw new Error("API алдаа");
      const data = await res.json();
      addMsg(data.answer || localFallbackReply(q), "bot");
    } catch {
      addMsg(localFallbackReply(q), "bot");
    }
  }

  sendBtn.addEventListener("click", () => ask(input.value));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") ask(input.value);
  });
  panel.querySelectorAll(".mardo-ai-quick button").forEach((b) => {
    b.addEventListener("click", () => ask(b.dataset.q));
  });
  window.openMardoAssistantWithPrompt = function (presetMessage) {
    if (panel) {
      panel.style.display = "flex";
    }
    const msg =
      presetMessage ||
      "Эхлээд бараа материалаа бүртгэнэ үү. Борлуулалт → 3. Бүтээгдэхүүн & Харилцагч эсвэл 4. Бараа материал & Үлдэгдэл таб руу орж бараагаа нэмнэ үү.";
    const lastBot = msgs && msgs.lastElementChild;
    if (
      lastBot &&
      lastBot.classList.contains("mardo-msg") &&
      lastBot.classList.contains("bot") &&
      lastBot.textContent === msg
    ) {
      return;
    }
    addMsg(msg, "bot");
  };
})();
