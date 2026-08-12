(function () {
  "use strict";

  // ---------- storage helpers ----------
  function load(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }
  function save(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      /* storage unavailable/full - fail silently, in-memory state still works for this session */
    }
  }
  function makeId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2);
  }
  function getTodayDateString() {
    const d = new Date();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + mm + "-" + dd;
  }
  function debounce(fn, delay) {
    let timer = null;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), delay);
    };
  }

  // ---------- top bar ----------
  function renderTopbar() {
    const now = new Date();
    document.getElementById("todayDate").textContent = now.toLocaleDateString("ko-KR", {
      year: "numeric", month: "long", day: "numeric", weekday: "long"
    });
    const hour = now.getHours();
    let greeting;
    if (hour < 6) greeting = "일찍 오셨네요, 오늘도 화이팅하세요! 👋";
    else if (hour < 9) greeting = "좋은 아침입니다, 오늘 하루도 화이팅하세요! ☀️";
    else if (hour < 12) greeting = "활기찬 오전 보내고 계신가요? 💙";
    else if (hour < 14) greeting = "점심은 챙겨 드셨나요? 🍚";
    else if (hour < 18) greeting = "오후에도 힘내세요! 📈";
    else greeting = "오늘 하루도 수고 많으셨어요 🌙";
    document.getElementById("greeting").textContent = greeting;
  }

  // ---------- 관심종목 ----------
  let watchlist = load("wd.watchlist", []);
  const watchlistForm = document.getElementById("watchlistForm");
  const watchlistList = document.getElementById("watchlistList");
  const watchlistEmpty = document.getElementById("watchlistEmpty");
  const watchlistCount = document.getElementById("watchlistCount");
  const stockNameInput = document.getElementById("stockNameInput");
  const stockTickerInput = document.getElementById("stockTickerInput");

  function renderWatchlist() {
    watchlistList.innerHTML = "";
    watchlist.forEach(item => watchlistList.appendChild(createStockCardEl(item)));
    watchlistEmpty.hidden = watchlist.length !== 0;
    watchlistCount.textContent = String(watchlist.length);
  }

  function createStockCardEl(item) {
    const li = document.createElement("li");
    li.className = "stock-card";
    li.dataset.id = item.id;

    const info = document.createElement("div");
    info.className = "stock-card__info";
    const name = document.createElement("span");
    name.className = "stock-card__name";
    name.textContent = item.name;
    info.appendChild(name);
    if (item.ticker) {
      const ticker = document.createElement("span");
      ticker.className = "stock-card__ticker";
      ticker.textContent = item.ticker;
      info.appendChild(ticker);
    }

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "icon-btn stock-card__remove";
    removeBtn.textContent = "✕";
    removeBtn.setAttribute("aria-label", item.name + " 삭제");

    li.appendChild(info);
    li.appendChild(removeBtn);
    return li;
  }

  function addStock(e) {
    e.preventDefault();
    const name = stockNameInput.value.trim();
    const ticker = stockTickerInput.value.trim();
    if (!name) return;
    watchlist.push({ id: makeId(), name, ticker, addedAt: new Date().toISOString() });
    save("wd.watchlist", watchlist);
    renderWatchlist();
    watchlistForm.reset();
    stockNameInput.focus();
  }

  function removeStock(id) {
    watchlist = watchlist.filter(i => i.id !== id);
    save("wd.watchlist", watchlist);
    renderWatchlist();
  }

  watchlistForm.addEventListener("submit", addStock);
  watchlistList.addEventListener("click", (e) => {
    const btn = e.target.closest(".stock-card__remove");
    if (!btn) return;
    removeStock(btn.closest(".stock-card").dataset.id);
  });

  // ---------- 메모 ----------
  const notesTextarea = document.getElementById("notesTextarea");
  const notesSavedIndicator = document.getElementById("notesSavedIndicator");

  function initNotes() {
    notesTextarea.value = load("wd.notes", "");
  }
  function updateSavedIndicator() {
    const now = new Date();
    const time = now.toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
    notesSavedIndicator.textContent = "저장됨 · " + time;
  }
  function saveNotes() {
    save("wd.notes", notesTextarea.value);
    updateSavedIndicator();
  }
  const debouncedSaveNotes = debounce(saveNotes, 400);
  notesTextarea.addEventListener("input", debouncedSaveNotes);
  notesTextarea.addEventListener("blur", saveNotes);

  // ---------- 오늘의 체크리스트 ----------
  const DEFAULT_CHECKLIST_ITEMS = [
    { id: makeId(), text: "시황 확인" },
    { id: makeId(), text: "관심종목 뉴스 체크" },
    { id: makeId(), text: "오늘 할 일 메모 정리" }
  ];

  let checklistItems = load("wd.checklist.items", null);
  let firstRun = false;
  if (checklistItems === null) {
    checklistItems = DEFAULT_CHECKLIST_ITEMS;
    firstRun = true;
  }
  let checklistChecked = {};

  const checklistForm = document.getElementById("checklistForm");
  const checklistList = document.getElementById("checklistList");
  const checklistInput = document.getElementById("checklistInput");
  const checklistProgress = document.getElementById("checklistProgress");

  // ASSUMPTION: 체크리스트 "항목"(할 일 텍스트)은 반복되는 개인 루틴으로 보고 계속 유지하고,
  // "오늘의"라는 표현에 맞춰 체크(완료) 여부만 날짜가 바뀌면 초기화한다.
  // 매일 항목까지 전부 비우는 동작을 원하면 이 함수에서 checklistItems도 초기화하도록 바꾸면 된다.
  function resetChecklistIfNewDay() {
    const today = getTodayDateString();
    const storedDate = load("wd.checklist.date", null);
    if (storedDate === today && !firstRun) {
      checklistChecked = load("wd.checklist.checked", {});
    } else {
      checklistChecked = {};
      save("wd.checklist.checked", checklistChecked);
      save("wd.checklist.date", today);
    }
    if (firstRun) {
      save("wd.checklist.items", checklistItems);
    }
  }

  function renderChecklist() {
    checklistList.innerHTML = "";
    checklistItems.forEach(item => checklistList.appendChild(createChecklistItemEl(item)));
    const total = checklistItems.length;
    const done = checklistItems.filter(i => checklistChecked[i.id]).length;
    checklistProgress.textContent = done + "/" + total + " 완료";
  }

  function createChecklistItemEl(item) {
    const li = document.createElement("li");
    const isDone = !!checklistChecked[item.id];
    li.className = "checklist-item" + (isDone ? " is-done" : "");
    li.dataset.id = item.id;

    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = isDone;
    const textSpan = document.createElement("span");
    textSpan.className = "text";
    textSpan.textContent = item.text;
    label.appendChild(checkbox);
    label.appendChild(textSpan);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "icon-btn checklist-item__remove";
    removeBtn.textContent = "✕";
    removeBtn.setAttribute("aria-label", item.text + " 삭제");

    li.appendChild(label);
    li.appendChild(removeBtn);
    return li;
  }

  function addChecklistItem(e) {
    e.preventDefault();
    const text = checklistInput.value.trim();
    if (!text) return;
    checklistItems.push({ id: makeId(), text });
    save("wd.checklist.items", checklistItems);
    renderChecklist();
    checklistForm.reset();
    checklistInput.focus();
  }

  function toggleChecklistItem(id) {
    checklistChecked[id] = !checklistChecked[id];
    save("wd.checklist.checked", checklistChecked);
    renderChecklist();
  }

  function removeChecklistItem(id) {
    checklistItems = checklistItems.filter(i => i.id !== id);
    delete checklistChecked[id];
    save("wd.checklist.items", checklistItems);
    save("wd.checklist.checked", checklistChecked);
    renderChecklist();
  }

  checklistForm.addEventListener("submit", addChecklistItem);
  checklistList.addEventListener("change", (e) => {
    if (e.target.matches('input[type="checkbox"]')) {
      toggleChecklistItem(e.target.closest(".checklist-item").dataset.id);
    }
  });
  checklistList.addEventListener("click", (e) => {
    const btn = e.target.closest(".checklist-item__remove");
    if (!btn) return;
    removeChecklistItem(btn.closest(".checklist-item").dataset.id);
  });

  // ---------- init ----------
  document.addEventListener("DOMContentLoaded", () => {
    renderTopbar();
    renderWatchlist();
    initNotes();
    resetChecklistIfNewDay();
    renderChecklist();
  });
})();
