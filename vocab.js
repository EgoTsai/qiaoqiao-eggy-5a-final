// =============================================================================
// 喬喬的小五～國三・每日 20 英文日常單字＆生活用語模組 (VocabModule)
// 30 天 × 每天 20 個 = 600 個（小五→小六→國一→國二→國三）｜美式真人 MP3＋閃卡＋20題防猜測驗＋積木拼字
// 與粉紅蛋仔學園共用蛋幣、盲盒、衣櫥寶箱與跨裝置備份！
// =============================================================================

window.createVocabModule = function createVocabModule(app, sfx, fx, E) {
  const V = window.ENGLISH_VOCAB_600;
  if (!V || !Array.isArray(V.days)) return null;

  // Build quick word index
  const WORD_BY_ID = {};
  const DAY_BY_NUM = {};
  V.days.forEach(d => {
    DAY_BY_NUM[d.day] = d;
    d.words.forEach(w => {
      WORD_BY_ID[w.id] = { ...w, day: d.day, theme: d.theme, grade: d.grade };
    });
  });

  // Reusable HTMLAudioElement for reliable mobile/tablet playback
  let activeAudio = null;
  let audioUnlocked = false;

  function unlockAudioOnce() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    try {
      const a = new Audio();
      a.muted = true;
      a.play().catch(() => {});
    } catch (e) {}
  }

  function speakWebFallback(text, rate = 0.92) {
    try {
      if (!("speechSynthesis" in window)) return;
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US";
      u.rate = rate;
      const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
      const enVoice = voices.find(v => /en[-_]US/i.test(v.lang) && /Google|Samantha|Jenny|Aria|Ana|Natural/i.test(v.name))
        || voices.find(v => /en[-_]US/i.test(v.lang))
        || voices.find(v => /^en/i.test(v.lang));
      if (enVoice) u.voice = enVoice;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }

  function getDefaultVocabState() {
    return {
      currentDay: 1,
      learnedWords: {},
      dailyCounts: {},
      dailyRewardClaimed: {},
      dayBestScore: {},
      dayQuizPassed: {},
      weakWords: [],
      spelledWords: {},
      streak: 0,
      lastCompletedDate: null,
      autoPlayAudio: true
    };
  }

  function normalizeVocabState(raw) {
    const def = getDefaultVocabState();
    const vs = Object.assign({}, def, raw || {});
    if (typeof vs.currentDay !== "number" || vs.currentDay < 1 || vs.currentDay > V.days.length) vs.currentDay = 1;
    if (!vs.learnedWords || typeof vs.learnedWords !== "object") vs.learnedWords = {};
    // Keep only IDs valid in current G5-G9 600-word bank
    const cleanLearned = {};
    Object.keys(vs.learnedWords).forEach(id => {
      if (WORD_BY_ID[id]) cleanLearned[id] = vs.learnedWords[id];
    });
    vs.learnedWords = cleanLearned;

    if (!vs.dailyCounts || typeof vs.dailyCounts !== "object") vs.dailyCounts = {};
    Object.keys(vs.dailyCounts).forEach(dk => {
      vs.dailyCounts[dk] = Array.isArray(vs.dailyCounts[dk])
        ? vs.dailyCounts[dk].filter(id => Boolean(WORD_BY_ID[id]))
        : [];
    });

    if (!vs.dailyRewardClaimed || typeof vs.dailyRewardClaimed !== "object") vs.dailyRewardClaimed = {};
    if (!vs.dayBestScore || typeof vs.dayBestScore !== "object") vs.dayBestScore = {};
    if (!vs.dayQuizPassed || typeof vs.dayQuizPassed !== "object") vs.dayQuizPassed = {};
    if (!Array.isArray(vs.weakWords)) vs.weakWords = [];
    vs.weakWords = vs.weakWords.filter(id => Boolean(WORD_BY_ID[id]));
    if (!vs.spelledWords || typeof vs.spelledWords !== "object") vs.spelledWords = {};
    if (typeof vs.autoPlayAudio !== "boolean") vs.autoPlayAudio = true;
    return vs;
  }

  function escHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function shuffleArr(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function diffDays(dateStrA, dateStrB) {
    if (!dateStrA || !dateStrB) return 999;
    const a = new Date(dateStrA + "T00:00:00");
    const b = new Date(dateStrB + "T00:00:00");
    return Math.round((b - a) / 86400000);
  }

  class VocabController {
    constructor() {
      this.mode = "cards"; // "cards" | "quiz" | "spell"
      this.showAllDays = false;
      this.levelFilter = "ALL"; // "ALL" | "G5" | "G6" | "G7" | "G8" | "G9"
      this.reviewWeakMode = false;

      // Flashcard state
      this.cardIdx = 0;
      this.hideMeaning = false;
      this.meaningRevealed = false;

      // Quiz state
      this.quizItems = [];
      this.quizIdx = 0;
      this.quizScore = 0;
      this.quizCombo = 0;
      this.quizAnswered = false;
      this.quizMissed = [];
      this.quizFinished = false;
      this.quizRewardInfo = null;

      // Spelling state
      this.spellWords = [];
      this.spellIdx = 0;
      this.spellTiles = [];
      this.spellAnswer = [];
      this.spellSolved = false;
      this.spellCorrectCount = 0;
      this.spellFinished = false;
      this._keyHandlerBound = null;
    }

    ensureState() {
      app.state.vocab = normalizeVocabState(app.state.vocab);
      const vs = app.state.vocab;
      // On a new day, if the current day's 20 words are already all learned, auto-advance to next unlearned day
      const tk = this.todayKey();
      const curDayObj = DAY_BY_NUM[vs.currentDay];
      if (!this._autoAdvancedToday && curDayObj && vs.lastCompletedDate && vs.lastCompletedDate < tk) {
        const curLearned = curDayObj.words.filter(w => vs.learnedWords[w.id]).length;
        if (curLearned >= 20) {
          vs.currentDay = this.getRecommendedDay();
        }
        this._autoAdvancedToday = true;
      }
      return vs;
    }

    todayKey() {
      return app.todayKey();
    }

    getTodayWords() {
      const vs = this.ensureState();
      const tk = this.todayKey();
      if (!Array.isArray(vs.dailyCounts[tk])) vs.dailyCounts[tk] = [];
      return vs.dailyCounts[tk];
    }

    getRecommendedDay() {
      const vs = this.ensureState();
      for (const d of V.days) {
        const learnedCnt = d.words.filter(w => vs.learnedWords[w.id]).length;
        if (learnedCnt < 20 || !vs.dayQuizPassed[d.day]) return d.day;
      }
      return 1;
    }

    getActiveWords() {
      const vs = this.ensureState();
      if (this.reviewWeakMode && vs.weakWords.length > 0) {
        return vs.weakWords.slice(0, 20).map(id => WORD_BY_ID[id]).filter(Boolean);
      }
      this.reviewWeakMode = false;
      const dayObj = DAY_BY_NUM[vs.currentDay] || V.days[0];
      return dayObj.words;
    }

    playWord(wordObjOrId, slow = false) {
      unlockAudioOnce();
      const w = typeof wordObjOrId === "string" ? WORD_BY_ID[wordObjOrId] : wordObjOrId;
      if (!w) return;
      if (!sfx.enabled) {
        app.toast("🔇 目前音效已靜音，點右上角喇叭圖示就能開啟發音喔！");
        return;
      }
      try {
        if (activeAudio) {
          activeAudio.pause();
          activeAudio.currentTime = 0;
        }
        const a = new Audio(w.audio + "?v=20261223b");
        a.playbackRate = slow ? 0.72 : 1.0;
        if ("preservesPitch" in a) a.preservesPitch = true;
        activeAudio = a;
        const p = a.play();
        if (p && typeof p.catch === "function") {
          p.catch(() => speakWebFallback(w.w, slow ? 0.68 : 0.92));
        }
      } catch (e) {
        speakWebFallback(w.w, slow ? 0.68 : 0.92);
      }
    }

    playExample(wordObjOrId) {
      unlockAudioOnce();
      const w = typeof wordObjOrId === "string" ? WORD_BY_ID[wordObjOrId] : wordObjOrId;
      if (!w || !w.ex) return;
      if (!sfx.enabled) {
        app.toast("🔇 目前音效已靜音，點右上角喇叭圖示就能開啟發音喔！");
        return;
      }
      speakWebFallback(w.ex, 0.88);
    }

    markWordLearned(wordId, silent = false) {
      const vs = this.ensureState();
      const tk = this.todayKey();
      const w = WORD_BY_ID[wordId];
      if (!w) return;

      vs.learnedWords[wordId] = { day: w.day, date: tk };
      if (!Array.isArray(vs.dailyCounts[tk])) vs.dailyCounts[tk] = [];
      if (!vs.dailyCounts[tk].includes(wordId)) {
        vs.dailyCounts[tk].push(wordId);
      }

      // Check daily 20-word completion milestone!
      const todayLen = vs.dailyCounts[tk].length;
      if (todayLen >= 20 && !vs.dailyRewardClaimed[tk]) {
        vs.dailyRewardClaimed[tk] = true;
        const dGap = diffDays(vs.lastCompletedDate, tk);
        if (dGap === 1) vs.streak = (vs.streak || 0) + 1;
        else if (dGap !== 0) vs.streak = 1;
        vs.lastCompletedDate = tk;

        app.state.coins = (app.state.coins || 0) + 150;
        const chest = app.grantStarMatchedReward(4);
        app.saveState();
        sfx.starFanfare(5);
        fx.burst(110);
        if (!silent) {
          app.toast(`🎉 恭喜完成今日 20 單字目標！獲得 +150 🪙 蛋幣＆【${chest.item.name}】！`);
        }
        return { dailyJustCompleted: true, chest };
      }
      app.saveState();
      return { dailyJustCompleted: false };
    }

    toggleWeakWord(wordId, forceAdd = false) {
      const vs = this.ensureState();
      const has = vs.weakWords.includes(wordId);
      if (forceAdd) {
        if (!has) vs.weakWords.push(wordId);
      } else {
        vs.weakWords = has ? vs.weakWords.filter(x => x !== wordId) : [...vs.weakWords, wordId];
      }
      app.saveState();
    }

    // -------------------------------------------------------------------------
    // HOME DASHBOARD WIDGET
    // -------------------------------------------------------------------------
    renderHomeWidget() {
      const box = document.getElementById("home-vocab-banner");
      if (!box) return;
      const vs = this.ensureState();
      const todayCnt = this.getTodayWords().length;
      const totalLearned = Object.keys(vs.learnedWords).length;
      const recDay = this.getRecommendedDay();
      const dayObj = DAY_BY_NUM[vs.currentDay] || DAY_BY_NUM[recDay] || V.days[0];
      const dayLearned = dayObj.words.filter(w => vs.learnedWords[w.id]).length;
      const pct = Math.min(100, Math.round((todayCnt / 20) * 100));
      const doneToday = todayCnt >= 20;

      box.innerHTML = `
        <div class="subject-card vocab">
          <div class="vocab-home-grid">
            <div style="display:flex;flex-direction:column;gap:8px;min-width:0;">
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;">
                <span class="tier-badge ${doneToday ? "tier-5" : "tier-4"}">${doneToday ? "🏆 今日 20 單字已達標！" : "🔤 小五～國三・每日 20 日常單字＆生活用語"}</span>
                <span class="tier-badge tier-3">🔥 連續 ${vs.streak || 0} 天</span>
                <span class="tier-badge tier-2">📚 累計 ${totalLearned} / 600 個</span>
              </div>
              <strong style="font-size:calc(17px * var(--font-scale));color:#2c3a67;">
                🔤 喬喬的英文每日 20 單字＆生活用語館（小五→國三）
              </strong>
              <div style="font-size:12.5px;color:#526187;font-weight:700;line-height:1.45;">
                目前進度：<strong>Day ${dayObj.day} ${dayObj.emoji} ${dayObj.theme}</strong>（${dayObj.grade}・本課已背 ${dayLearned}/20 個）。小五到國三循序升級，每天完成 20 個即領 <strong>+150 🪙 蛋幣＋4★寶箱</strong>！
              </div>
              <div>
                <div style="display:flex;justify-content:space-between;font-size:11.5px;font-weight:900;color:#415687;margin-bottom:4px;">
                  <span>🎯 今日 20 單字進度（${Math.min(todayCnt, 20)} / 20 字）</span>
                  <span>${pct}%</span>
                </div>
                <div class="progress-track" style="background:#e6f4ff;border-color:#b6dcff;">
                  <div class="progress-fill" style="width:${pct}%;background:linear-gradient(90deg,#37b7ff,#38dbb4,#ff69b0);"></div>
                </div>
              </div>
            </div>
            <div class="vocab-home-actions">
              <button class="candy-btn mint full" onclick="app.openVocab('cards')">📖 開始背今日 20 單字</button>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;width:100%;">
                <button class="candy-btn pink sm" onclick="app.openVocab('quiz')">🎯 考 20 題驗收</button>
                <button class="candy-btn yellow sm" onclick="app.openVocab('spell')">✍️ 字母拼字</button>
              </div>
            </div>
          </div>
        </div>`;
    }

    // -------------------------------------------------------------------------
    // MAIN VOCAB VIEW RENDERER
    // -------------------------------------------------------------------------
    open(mode = null, dayNum = null) {
      const vs = this.ensureState();
      if (dayNum && DAY_BY_NUM[dayNum]) {
        vs.currentDay = dayNum;
        this.reviewWeakMode = false;
        this.cardIdx = 0;
        app.saveState();
      }
      if (mode) this.mode = mode;
      if (this.mode === "quiz") this.initQuiz();
      else if (this.mode === "spell") this.initSpell();
      this.render();
    }

    setMode(mode) {
      sfx.pop();
      this.mode = mode;
      if (mode === "quiz") this.initQuiz();
      else if (mode === "spell") this.initSpell();
      this.render();
    }

    selectDay(dayNum) {
      sfx.pop();
      const vs = this.ensureState();
      vs.currentDay = Math.max(1, Math.min(V.days.length, Number(dayNum) || 1));
      this.reviewWeakMode = false;
      this.cardIdx = 0;
      this.meaningRevealed = false;
      app.saveState();
      if (this.mode === "quiz") this.initQuiz();
      else if (this.mode === "spell") this.initSpell();
      this.render();
    }

    stepDay(delta) {
      const vs = this.ensureState();
      let next = vs.currentDay + delta;
      if (next < 1) next = V.days.length;
      if (next > V.days.length) next = 1;
      this.selectDay(next);
    }

    jumpRecommendedDay() {
      this.selectDay(this.getRecommendedDay());
      app.toast(`📅 已跳轉到建議進度：Day ${this.ensureState().currentDay}！`);
    }

    toggleAllDaysGrid() {
      sfx.pop();
      this.showAllDays = !this.showAllDays;
      this.render();
    }

    setLevelFilter(lvl) {
      sfx.pop();
      this.levelFilter = lvl;
      this.showAllDays = true;
      // Also jump to first day of selected level if current day isn't in that level
      if (lvl !== "ALL") {
        const vs = this.ensureState();
        const curObj = DAY_BY_NUM[vs.currentDay];
        if (!curObj || curObj.level !== lvl) {
          const first = V.days.find(d => d.level === lvl);
          if (first) {
            vs.currentDay = first.day;
            this.reviewWeakMode = false;
            this.cardIdx = 0;
            this.meaningRevealed = false;
            app.saveState();
            if (this.mode === "quiz") this.initQuiz();
            else if (this.mode === "spell") this.initSpell();
          }
        }
      }
      this.render();
    }

    startWeakReview() {
      const vs = this.ensureState();
      if (vs.weakWords.length === 0) {
        app.toast("🌟 太棒了！目前沒有不熟單字喔！");
        return;
      }
      sfx.pop();
      this.reviewWeakMode = true;
      this.cardIdx = 0;
      this.mode = "quiz";
      this.initQuiz();
      this.render();
    }

    exitWeakReview() {
      sfx.pop();
      this.reviewWeakMode = false;
      this.cardIdx = 0;
      if (this.mode === "quiz") this.initQuiz();
      else if (this.mode === "spell") this.initSpell();
      this.render();
    }

    toggleAutoPlay() {
      sfx.pop();
      const vs = this.ensureState();
      vs.autoPlayAudio = !vs.autoPlayAudio;
      app.saveState();
      this.render();
      app.toast(vs.autoPlayAudio ? "🔊 已開啟翻卡自動發音！" : "🔇 已關閉翻卡自動發音（點擊喇叭仍可聽）");
    }

    toggleHideMeaning() {
      sfx.pop();
      this.hideMeaning = !this.hideMeaning;
      this.meaningRevealed = false;
      this.render();
    }

    revealMeaning() {
      sfx.pop();
      this.meaningRevealed = true;
      this.render();
    }

    render() {
      const root = document.getElementById("vocab-app-root");
      if (!root) return;
      const vs = this.ensureState();
      const dayObj = DAY_BY_NUM[vs.currentDay] || V.days[0];
      const todayCnt = this.getTodayWords().length;
      const totalLearned = Object.keys(vs.learnedWords).length;
      const pctToday = Math.min(100, Math.round((todayCnt / 20) * 100));
      const isLine = /Line\//i.test(navigator.userAgent || "");

      const dayOptions = V.days.map(d => {
        const cnt = d.words.filter(w => vs.learnedWords[w.id]).length;
        const mark = vs.dayQuizPassed[d.day] ? "✅" : cnt >= 20 ? "📖" : "🔓";
        return `<option value="${d.day}" ${d.day === vs.currentDay ? "selected" : ""}>${mark} Day ${String(d.day).padStart(2, "0")}｜${d.emoji} ${d.theme}（${cnt}/20・${d.grade}）</option>`;
      }).join("");

      const levelsMeta = (V.meta && V.meta.levels) || [
        { id: "ALL", label: "全部 30 天" },
        { id: "G5", label: "🟢 小五 (Day 1-6)" },
        { id: "G6", label: "🔵 小六 (Day 7-12)" },
        { id: "G7", label: "🟣 國一 (Day 13-18)" },
        { id: "G8", label: "🟠 國二 (Day 19-24)" },
        { id: "G9", label: "🔴 國三 (Day 25-30)" }
      ];
      const filteredDays = this.levelFilter === "ALL"
        ? V.days
        : V.days.filter(d => d.level === this.levelFilter);

      const levelBarHtml = `
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
          <span style="font-size:11.5px;font-weight:900;color:#4f5e88;">🎓 程度跳級：</span>
          ${levelsMeta.map(lv => `
            <button type="button" class="chip-btn ${lv.id === "ALL" ? "sky" : "pink"} ${this.levelFilter === lv.id ? "active" : ""}" onclick="app.vocab.setLevelFilter('${lv.id}')">
              ${lv.label}
            </button>`).join("")}
        </div>`;

      const allDaysHtml = this.showAllDays ? `
        <div class="vocab-days-grid">
          ${filteredDays.map(d => {
            const cnt = d.words.filter(w => vs.learnedWords[w.id]).length;
            const passed = Boolean(vs.dayQuizPassed[d.day]);
            const active = !this.reviewWeakMode && d.day === vs.currentDay;
            return `
              <button type="button" class="vocab-day-tile ${active ? "active" : ""} ${passed ? "passed" : ""}" onclick="app.vocab.selectDay(${d.day})">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
                  <span style="font-size:11px;font-weight:900;color:#2b72b8;">Day ${d.day} · ${d.level}</span>
                  <span style="font-size:11px;font-weight:900;color:${passed ? "#0e9f76" : "#df3a89"};">${passed ? "✅ 過關" : `${cnt}/20`}</span>
                </div>
                <div style="font-size:13px;font-weight:900;color:#33223e;margin-top:2px;">${d.emoji} ${d.theme}</div>
                <div style="font-size:10.5px;font-weight:800;color:#7a6884;">${d.grade}</div>
              </button>`;
          }).join("")}
        </div>` : "";

      const modeBody = this.mode === "cards"
        ? this.renderCardsHTML()
        : this.mode === "quiz"
          ? this.renderQuizHTML()
          : this.renderSpellHTML();

      root.innerHTML = `
        ${isLine ? `
          <div class="eggy-card" style="background:#fff9db;border-color:#ffd54f;padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
            <span style="font-size:12.5px;font-weight:900;color:#7d4e00;">🔊 提示：若在 LINE 內建瀏覽器聽不到英文發音，請點右上角「⋮」選擇「以預設瀏覽器開啟」喔！</span>
          </div>` : ""}

        <!-- DAILY 20-WORD MISSION HEADER CARD -->
        <div class="eggy-card vocab-hero-card">
          <div class="vocab-top-split">
            <div style="display:flex;align-items:center;gap:14px;min-width:0;">
              <div class="vocab-buddy-ring" onclick="app.switchTab('wardrobe')" title="點我幫蛋仔換裝！">
                ${E.renderEggySVG(app.state.equipped, { showFrame: true })}
              </div>
              <div style="min-width:0;flex:1;">
                <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
                  <span class="tier-badge ${todayCnt >= 20 ? "tier-5" : "tier-4"}">${todayCnt >= 20 ? "🎉 今日 20 單字已達標！" : "🎯 小五～國三・每日 20 個單字＆生活用語"}</span>
                  <span class="tier-badge tier-3">🔥 連續 ${vs.streak || 0} 天</span>
                  <span class="tier-badge tier-2">📚 已背 ${totalLearned} / 600 個</span>
                </div>
                <h2 style="margin:6px 0 3px;font-size:clamp(17px,2vw,22px);font-weight:900;color:#2b355e;">
                  ${this.reviewWeakMode
                    ? `🔄 英文不熟單字加強營（共 ${this.getActiveWords().length} 字）`
                    : `🔤 Day ${dayObj.day}：${dayObj.emoji} ${dayObj.theme}（${dayObj.grade}）`}
                </h2>
                <div style="display:flex;justify-content:space-between;font-size:11.5px;font-weight:900;color:#4f5e88;margin:6px 0 4px;">
                  <span>今日任務：已背熟 ${Math.min(todayCnt, 20)} / 20 個單字（達標送 +150 🪙 蛋幣＋4★寶箱！）</span>
                  <span>${pctToday}%</span>
                </div>
                <div class="progress-track" style="background:#e8f4ff;border-color:#b8dcff;">
                  <div class="progress-fill" style="width:${pctToday}%;background:linear-gradient(90deg,#38b6ff,#35d9b4,#ff69b0);"></div>
                </div>
              </div>
            </div>

            <!-- Day Picker + Quick Actions -->
            <div class="vocab-day-controls">
              <div class="stage-select-row">
                <button class="step-btn" onclick="app.vocab.stepDay(-1)" title="前一天">◀</button>
                <select class="eggy-select" onchange="app.vocab.selectDay(this.value)" aria-label="選擇英文單字天數">
                  ${dayOptions}
                </select>
                <button class="step-btn" onclick="app.vocab.stepDay(1)" title="下一天">▶</button>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:6px;">
                <button class="chip-btn sky" onclick="app.vocab.jumpRecommendedDay()">📅 今日進度</button>
                <button class="chip-btn pink ${this.showAllDays ? "active" : ""}" onclick="app.vocab.toggleAllDaysGrid()">📋 30天課表</button>
                <button class="chip-btn berry ${this.reviewWeakMode ? "active" : ""}" onclick="${this.reviewWeakMode ? "app.vocab.exitWeakReview()" : "app.vocab.startWeakReview()"}">
                  ${this.reviewWeakMode ? "↩️ 回每日進度" : `⭐ 不熟單字 (${vs.weakWords.length})`}
                </button>
                <button class="chip-btn mint ${vs.autoPlayAudio ? "active" : ""}" onclick="app.vocab.toggleAutoPlay()">
                  ${vs.autoPlayAudio ? "🔊 自動播音：開" : "🔇 自動播音：關"}
                </button>
              </div>
            </div>
          </div>
          ${levelBarHtml}
          ${allDaysHtml}
        </div>

        <!-- 3-MODE SWITCHER TABS -->
        <div class="vocab-mode-tabs">
          <button class="vocab-mode-btn ${this.mode === "cards" ? "active" : ""}" onclick="app.vocab.setMode('cards')">
            <span>📖</span>
            <div>
              <strong>1. 互動發音閃卡</strong>
              <small>逐字聽發音、看例句記熟</small>
            </div>
          </button>
          <button class="vocab-mode-btn ${this.mode === "quiz" ? "active" : ""}" onclick="app.vocab.setMode('quiz')">
            <span>🎯</span>
            <div>
              <strong>2. 20 題綜合測驗</strong>
              <small>聽音＋英選中＋中選英驗收</small>
            </div>
          </button>
          <button class="vocab-mode-btn ${this.mode === "spell" ? "active" : ""}" onclick="app.vocab.setMode('spell')">
            <span>✍️</span>
            <div>
              <strong>3. 字母積木拼字</strong>
              <small>點積木拼出單字加深記憶</small>
            </div>
          </button>
        </div>

        ${modeBody}
      `;

      this.bindSpellKeyboard();
    }

    // -------------------------------------------------------------------------
    // MODE 1: INTERACTIVE PRONUNCIATION FLASHCARDS (20 WORDS / DAY)
    // -------------------------------------------------------------------------
    goCard(idx, shouldPlay = true) {
      const words = this.getActiveWords();
      if (!words.length) return;
      this.cardIdx = ((idx % words.length) + words.length) % words.length;
      this.meaningRevealed = false;
      this.render();
      if (shouldPlay && this.ensureState().autoPlayAudio) {
        this.playWord(words[this.cardIdx], false);
      }
    }

    cardGotIt() {
      const words = this.getActiveWords();
      const w = words[this.cardIdx];
      if (!w) return;
      sfx.correct();
      const vs = this.ensureState();
      // Remove from weak words if reviewing and marked known
      if (this.reviewWeakMode) {
        vs.weakWords = vs.weakWords.filter(id => id !== w.id);
      }
      this.markWordLearned(w.id);

      const dayLearned = words.filter(x => vs.learnedWords[x.id]).length;
      if (this.cardIdx + 1 < words.length) {
        this.goCard(this.cardIdx + 1, true);
      } else {
        this.render();
        if (dayLearned >= words.length) {
          sfx.starFanfare(4);
          fx.burst(70);
          app.toast("🎉 這 20 個單字都看熟囉！來挑戰「20 題綜合測驗」驗收拿蛋幣吧！");
        }
      }
    }

    cardMarkWeak() {
      const words = this.getActiveWords();
      const w = words[this.cardIdx];
      if (!w) return;
      sfx.pop();
      this.toggleWeakWord(w.id, true);
      app.toast(`⭐ 已將「${w.w}（${w.zh}）」加入不熟單字，等一下測驗會加強複習！`);
      if (this.cardIdx + 1 < words.length) {
        this.goCard(this.cardIdx + 1, true);
      } else {
        this.render();
      }
    }

    renderCardsHTML() {
      const vs = this.ensureState();
      const words = this.getActiveWords();
      if (this.cardIdx >= words.length) this.cardIdx = 0;
      const w = words[this.cardIdx];
      const isLearned = Boolean(vs.learnedWords[w.id]);
      const isWeak = vs.weakWords.includes(w.id);
      const showZh = !this.hideMeaning || this.meaningRevealed;
      const dayLearnedCnt = words.filter(x => vs.learnedWords[x.id]).length;

      const dotsHtml = words.map((item, i) => {
        const done = Boolean(vs.learnedWords[item.id]);
        const weak = vs.weakWords.includes(item.id);
        const cur = i === this.cardIdx;
        return `<button type="button" class="vocab-dot ${cur ? "active" : ""} ${done ? "done" : ""} ${weak ? "weak" : ""}" onclick="app.vocab.goCard(${i}, true)" title="${item.w} (${item.zh})">${i + 1}</button>`;
      }).join("");

      const overviewHtml = words.map((item, i) => {
        const done = Boolean(vs.learnedWords[item.id]);
        const cur = i === this.cardIdx;
        return `
          <button type="button" class="vocab-mini-chip ${cur ? "active" : ""} ${done ? "done" : ""}" onclick="app.vocab.goCard(${i}, true)">
            <span class="mini-em">${item.emoji}</span>
            <span class="mini-en">${escHtml(item.w)}</span>
            <span class="mini-zh">${escHtml(item.zh)}</span>
            <span class="mini-st">${done ? "✓" : "🔊"}</span>
          </button>`;
      }).join("");

      return `
        <div class="eggy-card pink-glow" style="display:flex;flex-direction:column;gap:14px;">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="tier-badge tier-4">第 ${this.cardIdx + 1} / ${words.length} 個單字</span>
              <span class="tier-badge ${dayLearnedCnt >= words.length ? "tier-5" : "tier-2"}">本課已記熟 ${dayLearnedCnt} / ${words.length}</span>
            </div>
            <button class="chip-btn pink ${this.hideMeaning ? "active" : ""}" onclick="app.vocab.toggleHideMeaning()">
              ${this.hideMeaning ? "👀 恢復顯示中文" : "🙈 遮住中文考考自己"}
            </button>
          </div>

          <!-- 20-dot clickable progress strip -->
          <div class="vocab-dots-strip">${dotsHtml}</div>

          <!-- BIG FLASHCARD STAGE -->
          <div class="vocab-flashcard-stage">
            <div class="vocab-fc-left">
              <div class="vocab-fc-emoji">${w.emoji}</div>
              <div class="vocab-fc-word">${escHtml(w.w)}</div>
              <div class="vocab-fc-phonics">
                <span class="tier-badge ${w.pos === "生活用語" ? "tier-4" : "tier-1"}">${w.pos === "生活用語" ? "💬 生活用語" : escHtml(w.pos)}</span>
                <span>${escHtml(w.kk)}</span>
              </div>
              <div class="vocab-audio-row">
                <button class="candy-btn mint sm" onclick="app.vocab.playWord('${w.id}', false)">🔊 聽標準發音</button>
                <button class="candy-btn soft sm" onclick="app.vocab.playWord('${w.id}', true)">🐢 慢速聽</button>
              </div>
            </div>

            <div class="vocab-fc-right">
              ${showZh ? `
                <div class="vocab-meaning-box">
                  <div style="font-size:11.5px;font-weight:900;color:#df3a89;">中文意思</div>
                  <div class="vocab-zh-big">${escHtml(w.zh)}</div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;">
                    ${isLearned ? `<span class="tier-badge tier-5">✓ 已標記記熟</span>` : ""}
                    ${isWeak ? `<span class="tier-badge tier-3">⭐ 加強複習中</span>` : ""}
                  </div>
                </div>
                <div class="vocab-example-box">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                    <span style="font-size:11.5px;font-weight:900;color:#2b72b8;">💬 實用生活例句</span>
                    <button class="chip-btn sky" onclick="app.vocab.playExample('${w.id}')">🗣️ 唸例句</button>
                  </div>
                  <div style="font-size:calc(15.5px * var(--font-scale));font-weight:800;color:#2c223e;line-height:1.45;">${escHtml(w.ex)}</div>
                  <div style="font-size:calc(13px * var(--font-scale));color:#6f5270;margin-top:3px;">${escHtml(w.exZh)}</div>
                </div>
              ` : `
                <div class="vocab-meaning-hidden" onclick="app.vocab.revealMeaning()">
                  <div style="font-size:36px;">🙈</div>
                  <strong style="font-size:16px;color:#c92a76;">中文已遮住！想一想是什麼意思？</strong>
                  <span class="candy-btn pink sm">👀 點這裡翻開答案</span>
                </div>
              `}
            </div>
          </div>

          <!-- CARD ACTION BUTTONS -->
          <div class="vocab-card-actions">
            <button class="candy-btn soft" onclick="app.vocab.goCard(${this.cardIdx - 1}, true)">◀ 上一個</button>
            <button class="candy-btn yellow" onclick="app.vocab.cardMarkWeak()">⭐ 還不太熟（加入加強）</button>
            <button class="candy-btn rainbow" onclick="app.vocab.cardGotIt()">✅ 我記住了！下一個 →</button>
          </div>

          ${dayLearnedCnt >= words.length ? `
            <div style="background:#ecfff8;border:2.5px solid #35d9b4;border-radius:18px;padding:12px 16px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;">
              <strong style="color:#0b755b;">🎊 本課 20 個單字都看過囉！馬上考一次 20 題驗收，拿滿分星星與蛋幣！</strong>
              <button class="candy-btn pink sm" onclick="app.vocab.setMode('quiz')">🎯 立刻考 20 題驗收 →</button>
            </div>` : ""}
        </div>

        <!-- ALL 20 WORDS QUICK AUDIO TABLE -->
        <div class="eggy-card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:6px;">
            <strong style="font-size:15px;">📋 本課 20 個單字總覽（點任一字直接發音！）</strong>
            <span style="font-size:11.5px;font-weight:800;color:#7a5980;">每天背完這 20 個就超厲害！</span>
          </div>
          <div class="vocab-overview-grid">${overviewHtml}</div>
        </div>
      `;
    }

    // -------------------------------------------------------------------------
    // MODE 2: 20-QUESTION MIXED ANTI-GUESSING QUIZ (LISTEN + EN->ZH + ZH->EN)
    // -------------------------------------------------------------------------
    initQuiz() {
      const words = this.getActiveWords();
      const vs = this.ensureState();
      const dayPool = (DAY_BY_NUM[vs.currentDay] || V.days[0]).words;
      const fallbackPool = V.days.flatMap(d => d.words);
      const shuffled = shuffleArr(words);

      // Mix 3 question types evenly across the 20 words!
      const types = ["listen", "en2zh", "zh2en"];
      this.quizItems = shuffled.map((w, idx) => {
        const qType = types[idx % 3];
        // Pick 3 distractors from SAME day first (same theme & grade!), distinct English and Chinese
        let pool = dayPool.filter(x => x.id !== w.id && x.zh !== w.zh);
        if (pool.length < 3) {
          pool = pool.concat(fallbackPool.filter(x => x.id !== w.id && x.zh !== w.zh && !pool.some(p => p.id === x.id)));
        }
        // Prefer similar word length so zero guessing bias!
        const scored = pool.map(x => ({
          x,
          diff: Math.abs(x.w.length - w.w.length) + (x.pos === w.pos ? 0 : 2) + Math.random() * 2.5
        })).sort((a, b) => a.diff - b.diff);
        const distractors = scored.slice(0, 3).map(s => s.x);
        const choices = shuffleArr([w, ...distractors]).map(c => ({
          id: c.id,
          label: qType === "zh2en" ? c.w : `${c.zh}`,
          sub: qType === "zh2en" ? c.kk : `${c.pos}`,
          ok: c.id === w.id
        }));
        return {
          word: w,
          qType,
          choices,
          ansIdx: choices.findIndex(c => c.ok)
        };
      });

      this.quizIdx = 0;
      this.quizScore = 0;
      this.quizCombo = 0;
      this.quizAnswered = false;
      this.quizMissed = [];
      this.quizFinished = false;
      this.quizRewardInfo = null;

      // Auto-play first listen question if audio enabled
      setTimeout(() => {
        const first = this.quizItems[0];
        if (this.mode === "quiz" && first && (first.qType === "listen" || this.ensureState().autoPlayAudio)) {
          if (first.qType !== "zh2en") this.playWord(first.word, false);
        }
      }, 220);
    }

    answerQuiz(choiceIdx) {
      if (this.quizAnswered || this.quizFinished) return;
      this.quizAnswered = true;
      const item = this.quizItems[this.quizIdx];
      const ok = choiceIdx === item.ansIdx;
      const vs = this.ensureState();

      item.choices.forEach((_, idx) => {
        const b = document.getElementById(`vqopt-${idx}`);
        if (!b) return;
        b.disabled = true;
        if (idx === item.ansIdx) b.classList.add("correct");
        else if (idx === choiceIdx && !ok) b.classList.add("wrong");
      });

      const fb = document.getElementById("vq-feedback");
      const title = document.getElementById("vq-fb-title");
      const detail = document.getElementById("vq-fb-detail");
      if (fb) fb.classList.remove("hidden-el");

      if (ok) {
        sfx.correct();
        this.quizScore++;
        this.quizCombo++;
        this.markWordLearned(item.word.id, true);
        if (this.reviewWeakMode) {
          vs.weakWords = vs.weakWords.filter(id => id !== item.word.id);
          app.saveState();
        }
        if (fb) { fb.style.background = "#ecfff8"; fb.style.borderColor = "#38dbb4"; }
        if (title) { title.style.color = "#0b7b5f"; title.textContent = `🌟 答對囉！太棒了！(COMBO x${this.quizCombo})`; }
        this.renderVocabQuizBuddy("star", `答對「${item.word.w}」！繼續保持手感！✨`);
      } else {
        sfx.wrong();
        this.quizCombo = 0;
        this.quizMissed.push(item.word);
        this.toggleWeakWord(item.word.id, true);
        if (fb) { fb.style.background = "#fff2f7"; fb.style.borderColor = "#ff689b"; }
        if (title) { title.style.color = "#b81d4a"; title.textContent = `💝 正確答案是：${item.word.w} ＝ ${item.word.zh}（已加入不熟單字！）`; }
        this.renderVocabQuizBuddy("shy", "沒關係～點一下喇叭多聽一次就記住囉！");
      }

      if (detail) {
        detail.innerHTML = `<strong>${item.word.emoji} ${escHtml(item.word.w)}</strong>（${escHtml(item.word.kk)}）＝ <strong>${escHtml(item.word.zh)}</strong><br/>例句：${escHtml(item.word.ex)}（${escHtml(item.word.exZh)}）`;
      }
      this.playWord(item.word, false);
    }

    nextQuiz() {
      sfx.pop();
      if (this.quizIdx + 1 < this.quizItems.length) {
        this.quizIdx++;
        this.quizAnswered = false;
        this.render();
        const nextItem = this.quizItems[this.quizIdx];
        if (nextItem && (nextItem.qType === "listen" || (nextItem.qType === "en2zh" && this.ensureState().autoPlayAudio))) {
          setTimeout(() => this.playWord(nextItem.word, false), 180);
        }
      } else {
        this.finishQuiz();
      }
    }

    finishQuiz() {
      this.quizFinished = true;
      const total = Math.max(1, this.quizItems.length);
      const pct = Math.round((this.quizScore / total) * 100);
      const stars = pct >= 95 ? 5 : pct >= 85 ? 4 : pct >= 70 ? 3 : pct >= 50 ? 2 : 1;
      const coins = ({ 1: 30, 2: 50, 3: 80, 4: 120, 5: 160 })[stars];
      const vs = this.ensureState();

      app.state.coins = (app.state.coins || 0) + coins;
      if (!this.reviewWeakMode) {
        vs.dayBestScore[vs.currentDay] = Math.max(pct, vs.dayBestScore[vs.currentDay] || 0);
        if (pct >= 80) vs.dayQuizPassed[vs.currentDay] = true;
      }
      const drop = pct >= 70 ? app.grantStarMatchedReward(stars) : null;
      app.saveState();

      this.quizRewardInfo = { pct, stars, coins, drop, total };
      sfx.starFanfare(stars);
      fx.burst(pct >= 85 ? 100 : 55);
      this.render();
    }

    renderVocabQuizBuddy(expr, text) {
      const b = document.getElementById("vq-buddy-box");
      if (b) b.innerHTML = E.renderEggySVG({ ...app.state.equipped, expression: expr }, { showFrame: false });
      const t = document.getElementById("vq-buddy-cheer");
      if (t) t.textContent = text;
    }

    renderQuizHTML() {
      if (this.quizFinished && this.quizRewardInfo) {
        const r = this.quizRewardInfo;
        const sm = E.STAR_META[r.stars];
        const vs = this.ensureState();
        const nextDay = vs.currentDay < V.days.length ? vs.currentDay + 1 : 1;
        return `
          <div class="eggy-card pink-glow" style="text-align:center;display:flex;flex-direction:column;align-items:center;gap:14px;">
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:18px;">
              <div style="width:116px;height:116px;border-radius:28px;background:#fff;padding:6px;border:3px solid #ffb5da;box-shadow:var(--shadow-float);">
                ${E.renderEggySVG(app.state.equipped, { showFrame: true })}
              </div>
              <div style="text-align:left;max-width:440px;">
                <div style="font-size:30px;letter-spacing:4px;">${"⭐".repeat(r.stars)}</div>
                <span class="tier-badge ${r.pct >= 80 ? "tier-5" : sm.cls}" style="font-size:13px;padding:5px 14px;">
                  ${r.pct >= 80 ? "🏆 本課 20 單字驗收過關！" : "💪 差一點點，再練一次就過關！"}
                </span>
                <h3 style="margin:6px 0 2px;font-size:20px;font-weight:900;">
                  英文 20 題測驗得分：${r.pct} 分（答對 ${this.quizScore} / ${r.total} 題）
                </h3>
                <div style="font-size:13px;font-weight:800;color:#b8256c;">獲得獎勵：+${r.coins} 🪙 蛋幣！</div>
              </div>
            </div>

            ${r.drop ? `
              <div style="width:100%;max-width:540px;background:#fff;border-radius:20px;padding:13px;border:2.5px solid #ffc6e3;display:flex;align-items:center;gap:12px;text-align:left;">
                <div style="width:70px;height:70px;border-radius:16px;background:#fff4fa;border:2px solid #ffc6e3;padding:3px;flex-shrink:0;">
                  ${E.renderItemCardSVG(r.drop.item, app.state.equipped)}
                </div>
                <div style="flex:1;min-width:0;">
                  <span class="tier-badge ${E.STAR_META[r.drop.item.stars].cls}">${E.STAR_META[r.drop.item.stars].stars} 單字驗收寶箱</span>
                  <div style="font-size:14.5px;font-weight:900;margin-top:3px;">${r.drop.item.name}</div>
                  <div style="font-size:11.5px;color:#11aa86;font-weight:800;">${r.drop.isNew ? "✨ NEW！已收入蛋仔衣櫥" : "已擁有，加贈 +25 🪙 蛋幣！"}</div>
                </div>
                <button class="candy-btn pink sm" onclick="app.equipItemNow('${r.drop.item.slot}', '${r.drop.item.id}')">💖 立刻穿</button>
              </div>` : ""}

            ${this.quizMissed.length > 0 ? `
              <div style="width:100%;max-width:640px;background:#fff8fb;border:2px solid #ffd2e8;border-radius:18px;padding:12px 14px;text-align:left;">
                <div style="font-size:13px;font-weight:900;color:#c92a76;margin-bottom:8px;">⭐ 本次答錯單字（已自動加入不熟單字，點喇叭複習！）：</div>
                <div style="display:flex;flex-wrap:wrap;gap:7px;">
                  ${this.quizMissed.map(w => `
                    <button class="chip-btn pink" onclick="app.vocab.playWord('${w.id}', false)">
                      🔊 ${w.emoji} ${escHtml(w.w)}（${escHtml(w.zh)}）
                    </button>`).join("")}
                </div>
              </div>` : ""}

            <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px;">
              <button class="candy-btn rainbow" onclick="app.vocab.setMode('spell')">✍️ 挑戰字母拼字</button>
              <button class="candy-btn mint" onclick="app.vocab.selectDay(${nextDay})">⏭️ 前往 Day ${nextDay}</button>
              <button class="candy-btn pink" onclick="app.vocab.initQuiz();app.vocab.render();">🔁 再測一次</button>
              <button class="candy-btn yellow" onclick="app.switchTab('blindbox')">🎁 去抽蛋仔盲盒</button>
            </div>
          </div>`;
      }

      if (!this.quizItems.length) this.initQuiz();
      const item = this.quizItems[this.quizIdx];
      const w = item.word;
      const pctBar = Math.round(((this.quizIdx + 1) / this.quizItems.length) * 100);
      const letters = ["A", "B", "C", "D"];

      let promptHtml = "";
      let typeLabel = "";
      if (item.qType === "listen") {
        typeLabel = "🎧 聽發音選中文";
        promptHtml = `
          <div style="text-align:center;display:flex;flex-direction:column;align-items:center;gap:10px;">
            <div style="font-size:14px;font-weight:900;color:#2b72b8;">仔細聽英文發音，選出正確的中文意思！</div>
            <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
              <button class="candy-btn mint" onclick="app.vocab.playWord('${w.id}', false)">🔊 再聽一次發音</button>
              <button class="candy-btn soft" onclick="app.vocab.playWord('${w.id}', true)">🐢 慢速播放</button>
            </div>
          </div>`;
      } else if (item.qType === "en2zh") {
        typeLabel = "👀 看英文選中文";
        promptHtml = `
          <div style="text-align:center;display:flex;flex-direction:column;align-items:center;gap:8px;">
            <div style="font-size:clamp(28px,4vw,38px);font-weight:900;color:#2b355e;letter-spacing:0.5px;">${escHtml(w.w)}</div>
            <div style="font-size:13px;font-weight:800;color:#7a6884;">${escHtml(w.kk)}</div>
            <button class="chip-btn sky" onclick="app.vocab.playWord('${w.id}', false)">🔊 聽這個字的發音</button>
          </div>`;
      } else {
        typeLabel = "💬 看中文選英文";
        promptHtml = `
          <div style="text-align:center;display:flex;flex-direction:column;align-items:center;gap:6px;">
            <div style="font-size:44px;line-height:1;">${w.emoji}</div>
            <div style="font-size:clamp(22px,3vw,30px);font-weight:900;color:#c92a76;">${escHtml(w.zh)}</div>
            <span class="tier-badge tier-1">${escHtml(w.pos)}</span>
          </div>`;
      }

      return `
        <div class="quiz-split-arena">
          <div class="eggy-card pink-glow" style="display:flex;flex-direction:column;gap:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <span class="tier-badge tier-4">第 ${this.quizIdx + 1} / ${this.quizItems.length} 題</span>
              <span class="tier-badge tier-3">${typeLabel}</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width:${pctBar}%"></div>
            </div>
            <div style="padding:20px 16px;border-radius:20px;background:#ffffff;border:2.5px solid #ffc6e3;min-height:142px;display:flex;flex-direction:column;justify-content:center;">
              ${promptHtml}
            </div>
            <div style="display:flex;align-items:center;gap:10px;">
              <div id="vq-buddy-box" style="width:66px;height:66px;border-radius:20px;background:#fff;border:2.5px solid #ffb8dc;padding:3px;flex-shrink:0;">
                ${E.renderEggySVG({ ...app.state.equipped, expression: this.quizCombo >= 2 ? "star" : "smile" }, { showFrame: false })}
              </div>
              <div id="vq-buddy-cheer" style="font-size:12.5px;font-weight:800;color:#734c6f;line-height:1.4;">
                ${this.quizCombo >= 2 ? `連對 ${this.quizCombo} 題囉！喬喬的英文越來越厲害啦！🔥` : "仔細聽發音、看清楚意思，一定答得出來！🍓"}
              </div>
            </div>
          </div>

          <div class="eggy-card" style="display:flex;flex-direction:column;gap:11px;">
            <div style="display:flex;flex-direction:column;gap:10px;">
              ${item.choices.map((c, idx) => `
                <button id="vqopt-${idx}" class="quiz-option-btn" onclick="app.vocab.answerQuiz(${idx})">
                  <span class="opt-letter">${letters[idx]}</span>
                  <span style="flex:1;display:flex;justify-content:space-between;align-items:center;gap:8px;">
                    <strong style="font-size:calc(16.5px * var(--font-scale));">${escHtml(c.label)}</strong>
                    <small style="font-size:11.5px;color:#8a6a88;font-weight:700;">${escHtml(c.sub)}</small>
                  </span>
                </button>`).join("")}
            </div>

            <div id="vq-feedback" class="hidden-el" style="padding:14px;border-radius:18px;border:2.5px solid;">
              <div id="vq-fb-title" style="font-weight:900;font-size:14.5px;"></div>
              <div id="vq-fb-detail" style="margin:6px 0 11px;font-size:calc(13px * var(--font-scale));line-height:1.55;"></div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <button class="chip-btn sky" onclick="app.vocab.playWord('${w.id}', false)">🔊 再聽一次</button>
                <button class="candy-btn pink sm" onclick="app.vocab.nextQuiz()">${this.quizIdx + 1 < this.quizItems.length ? "下一題 →" : "看成績結算 🏆"}</button>
              </div>
            </div>
          </div>
        </div>`;
    }

    // -------------------------------------------------------------------------
    // MODE 3: FUN LETTER-TILE SPELLING BUILDER (20 WORDS / DAY)
    // -------------------------------------------------------------------------
    initSpell() {
      this.spellWords = shuffleArr(this.getActiveWords());
      this.spellIdx = 0;
      this.spellCorrectCount = 0;
      this.spellFinished = false;
      this.loadSpellWord(0);
    }

    loadSpellWord(idx) {
      this.spellIdx = idx;
      this.spellSolved = false;
      const w = this.spellWords[idx];
      if (!w) return;
      // Extract only English letters (a-z) for tapping; spaces & apostrophes are displayed automatically!
      const lettersOnly = w.w.toLowerCase().replace(/[^a-z]/g, "").split("");
      this.spellTarget = lettersOnly.join("");
      this.spellTiles = shuffleArr(lettersOnly.map((ch, i) => ({ tid: i, ch, used: false })));
      if (lettersOnly.length > 2 && this.spellTiles.map(t => t.ch).join("") === this.spellTarget) {
        [this.spellTiles[0], this.spellTiles[1]] = [this.spellTiles[1], this.spellTiles[0]];
      }
      this.spellAnswer = [];
      setTimeout(() => {
        if (this.mode === "spell" && this.ensureState().autoPlayAudio) {
          this.playWord(w, false);
        }
      }, 200);
    }

    pickSpellTile(tid) {
      if (this.spellSolved || this.spellFinished) return;
      const tile = this.spellTiles.find(t => t.tid === tid && !t.used);
      if (!tile) return;
      sfx.pop();
      tile.used = true;
      this.spellAnswer.push(tile);
      this.checkSpellProgress();
    }

    removeSpellSlot(pos) {
      if (this.spellSolved || this.spellFinished) return;
      if (pos < 0 || pos >= this.spellAnswer.length) return;
      sfx.pop();
      const [removed] = this.spellAnswer.splice(pos, 1);
      if (removed) removed.used = false;
      this.render();
    }

    clearSpellAnswer() {
      if (this.spellSolved) return;
      sfx.pop();
      this.spellAnswer.forEach(t => { t.used = false; });
      this.spellAnswer = [];
      this.render();
    }

    hintSpellLetter() {
      if (this.spellSolved || this.spellFinished) return;
      const w = this.spellWords[this.spellIdx];
      if (!w) return;
      const target = this.spellTarget || w.w.toLowerCase().replace(/[^a-z]/g, "");
      let keep = 0;
      while (keep < this.spellAnswer.length && this.spellAnswer[keep].ch === target[keep]) keep++;
      while (this.spellAnswer.length > keep) {
        const rem = this.spellAnswer.pop();
        if (rem) rem.used = false;
      }
      const nextCh = target[keep];
      const matchTile = this.spellTiles.find(t => !t.used && t.ch === nextCh);
      if (matchTile) {
        sfx.pop();
        matchTile.used = true;
        this.spellAnswer.push(matchTile);
        this.checkSpellProgress();
      }
    }

    checkSpellProgress() {
      const w = this.spellWords[this.spellIdx];
      if (!w) return;
      const target = this.spellTarget || w.w.toLowerCase().replace(/[^a-z]/g, "");
      if (this.spellAnswer.length === target.length) {
        const typed = this.spellAnswer.map(t => t.ch).join("");
        if (typed === target) {
          this.spellSolved = true;
          this.spellCorrectCount++;
          const vs = this.ensureState();
          vs.spelledWords[w.id] = true;
          this.markWordLearned(w.id, true);
          sfx.correct();
          this.playWord(w, false);
          this.render();
        } else {
          sfx.wrong();
          app.toast("💡 順序有一點點不一樣喔！點字母可以退回，或按「💡 提示一個字母」！");
          this.render();
        }
      } else {
        this.render();
      }
    }

    nextSpellWord() {
      sfx.pop();
      if (this.spellIdx + 1 < this.spellWords.length) {
        this.loadSpellWord(this.spellIdx + 1);
        this.render();
      } else {
        this.spellFinished = true;
        app.state.coins = (app.state.coins || 0) + 100;
        app.saveState();
        sfx.starFanfare(5);
        fx.burst(90);
        this.render();
      }
    }

    bindSpellKeyboard() {
      if (this._keyHandlerBound) {
        window.removeEventListener("keydown", this._keyHandlerBound);
        this._keyHandlerBound = null;
      }
      if (app.currentTab !== "vocab" || this.mode !== "spell" || this.spellFinished) return;
      this._keyHandlerBound = (ev) => {
        if (app.currentTab !== "vocab" || this.mode !== "spell") return;
        const tag = (ev.target && ev.target.tagName) || "";
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        if (this.spellSolved && ev.key === "Enter") {
          ev.preventDefault();
          this.nextSpellWord();
          return;
        }
        if (ev.key === "Backspace" && this.spellAnswer.length > 0 && !this.spellSolved) {
          ev.preventDefault();
          this.removeSpellSlot(this.spellAnswer.length - 1);
          return;
        }
        if (/^[a-zA-Z]$/.test(ev.key) && !this.spellSolved) {
          const ch = ev.key.toLowerCase();
          const tile = this.spellTiles.find(t => !t.used && t.ch === ch);
          if (tile) {
            ev.preventDefault();
            this.pickSpellTile(tile.tid);
          }
        }
      };
      window.addEventListener("keydown", this._keyHandlerBound);
    }

    renderSpellHTML() {
      if (this.spellFinished) {
        const vs = this.ensureState();
        const nextDay = vs.currentDay < V.days.length ? vs.currentDay + 1 : 1;
        return `
          <div class="eggy-card pink-glow" style="text-align:center;display:flex;flex-direction:column;align-items:center;gap:12px;">
            <div style="font-size:48px;">✍️🏆✨</div>
            <h3 style="margin:0;font-size:21px;font-weight:900;color:#2b355e;">太強了！完成全部 ${this.spellWords.length} 個單字拼字挑戰！</h3>
            <div style="font-size:14px;font-weight:800;color:#df3a89;">獎勵 +100 🪙 蛋幣已入帳！</div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:4px;">
              <button class="candy-btn rainbow" onclick="app.vocab.selectDay(${nextDay})">⏭️ 挑戰明天 Day ${nextDay}</button>
              <button class="candy-btn pink" onclick="app.vocab.setMode('quiz')">🎯 回去考 20 題測驗</button>
              <button class="candy-btn yellow" onclick="app.switchTab('blindbox')">🎁 去抽盲盒！</button>
            </div>
          </div>`;
      }

      if (!this.spellWords.length) this.initSpell();
      const w = this.spellWords[this.spellIdx];
      const targetLetters = this.spellTarget || w.w.toLowerCase().replace(/[^a-z]/g, "");
      const targetLen = targetLetters.length;
      const pct = Math.round(((this.spellIdx + 1) / this.spellWords.length) * 100);

      // Build grouped slots so multi-word phrases display clean spaces & apostrophes automatically!
      let letterCursor = 0;
      const wordParts = w.w.split(" ");
      const slotsHtml = wordParts.map(part => {
        const inner = part.split("").map(rawCh => {
          if (!/[a-zA-Z]/.test(rawCh)) {
            return `<span class="spell-punct">${escHtml(rawCh)}</span>`;
          }
          const pos = letterCursor++;
          const picked = this.spellAnswer[pos];
          return `
            <button type="button" class="spell-slot ${picked ? "filled" : ""} ${this.spellSolved ? "solved" : ""}" onclick="app.vocab.removeSpellSlot(${pos})" ${!picked || this.spellSolved ? "disabled" : ""}>
              ${picked ? escHtml(picked.ch) : ""}
            </button>`;
        }).join("");
        return `<div class="spell-word-group">${inner}</div>`;
      }).join("");

      const tilesHtml = this.spellTiles.map(t => `
        <button type="button" class="spell-tile ${t.used ? "used" : ""}" onclick="app.vocab.pickSpellTile(${t.tid})" ${t.used || this.spellSolved ? "disabled" : ""}>
          ${escHtml(t.ch)}
        </button>`).join("");

      return `
        <div class="eggy-card pink-glow" style="display:flex;flex-direction:column;gap:14px;align-items:center;text-align:center;">
          <div style="width:100%;display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <span class="tier-badge tier-4">拼字第 ${this.spellIdx + 1} / ${this.spellWords.length} 題</span>
            <span class="tier-badge tier-2">點下方字母積木或直接鍵盤輸入 ⌨️</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${pct}%"></div>
          </div>

          <div style="display:flex;flex-direction:column;align-items:center;gap:6px;padding:6px 0;">
            <div style="font-size:48px;line-height:1;">${w.emoji}</div>
            <div style="font-size:clamp(22px,3vw,28px);font-weight:900;color:#c92a76;">${escHtml(w.zh)}</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:2px;">
              <span class="tier-badge ${w.pos === "生活用語" ? "tier-4" : "tier-1"}">${escHtml(w.pos)}（${wordParts.length > 1 ? `${wordParts.length} 個字・` : ""}${targetLen} 字母）</span>
              <button class="chip-btn sky" onclick="app.vocab.playWord('${w.id}', false)">🔊 聽發音</button>
              <button class="chip-btn mint" onclick="app.vocab.playWord('${w.id}', true)">🐢 慢速</button>
            </div>
          </div>

          <div class="spell-slots-row">${slotsHtml}</div>

          ${this.spellSolved ? `
            <div style="width:100%;max-width:560px;background:#ecfff8;border:2.5px solid #35d9b4;border-radius:18px;padding:12px 16px;display:flex;flex-direction:column;gap:8px;align-items:center;">
              <strong style="color:#0a795d;font-size:16px;">🌟 拼對啦！${escHtml(w.w)} ＝ ${escHtml(w.zh)}</strong>
              <div style="font-size:13px;color:#3d5e55;">${escHtml(w.ex)}（${escHtml(w.exZh)}）</div>
              <button class="candy-btn rainbow sm" onclick="app.vocab.nextSpellWord()">${this.spellIdx + 1 < this.spellWords.length ? "下一個單字 →" : "完成拼字領獎勵 🏆"}</button>
            </div>
          ` : `
            <div class="spell-tiles-row">${tilesHtml}</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:4px;">
              <button class="candy-btn yellow sm" onclick="app.vocab.hintSpellLetter()">💡 提示一個字母</button>
              <button class="candy-btn soft sm" onclick="app.vocab.clearSpellAnswer()">🧹 清除重拼</button>
              <button class="candy-btn soft sm" onclick="app.vocab.nextSpellWord()">⏭️ 先跳過這字</button>
            </div>
          `}
        </div>`;
    }
  }

  return new VocabController();
};
