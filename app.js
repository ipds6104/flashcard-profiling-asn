(() => {
  const CARDS = window.FLASHCARD_DATA || [];
  const STORAGE_KEY = "ipds6104_profiling_asn_fc_v1";

  const state = {
    theme: "light",
    sound: true,
    xp: 0,
    status: {}, // cardId -> "again" | "hard" | "good"
    deckId: "all",
    shuffled: false,
    queue: [],
    pos: 0,
    isFlipped: false,
    sessionReviewed: 0,
    sessionGood: 0,
    sessionXp: 0,
    combo: 0,
    maxCombo: 0,
  };

  // DOM refs
  const $ = (id) => document.getElementById(id);
  const elCard = $("flashcard");
  const elScene = $("card-container");
  const elComplete = $("complete-screen");
  const elDock = $("controls-dock");
  const elControlsFront = $("controls-front");
  const elControlsBack = $("controls-back");
  const elStampLeft = $("swipe-stamp-left");
  const elStampRight = $("swipe-stamp-right");
  const elXpToast = $("xp-toast");

  // Web Audio Synth (Zero external assets)
  let audioCtx = null;
  function playTone(type) {
    if (!state.sound) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      if (type === "flip") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(320, now);
        osc.frequency.exponentialRampToValueAtTime(520, now + 0.06);
        gain.gain.setValueAtTime(0.05, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        osc.start(now);
        osc.stop(now + 0.08);
      } else if (type === "good") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.06);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.start(now);
        osc.stop(now + 0.22);
      } else if (type === "again") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(260, now);
        osc.frequency.exponentialRampToValueAtTime(190, now + 0.12);
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.start(now);
        osc.stop(now + 0.14);
      } else if (type === "win") {
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
          const o = audioCtx.createOscillator();
          const g = audioCtx.createGain();
          o.type = "triangle";
          o.connect(g);
          g.connect(audioCtx.destination);
          o.frequency.setValueAtTime(freq, now + idx * 0.08);
          g.gain.setValueAtTime(0.08, now + idx * 0.08);
          g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.26);
          o.start(now + idx * 0.08);
          o.stop(now + idx * 0.08 + 0.26);
        });
      }
    } catch (_) {}
  }

  function vibrate(ms = 12) {
    if (navigator.vibrate) {
      try { navigator.vibrate(ms); } catch (_) {}
    }
  }

  function loadStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.theme === "dark" || parsed.theme === "light") state.theme = parsed.theme;
        if (typeof parsed.sound === "boolean") state.sound = parsed.sound;
        if (typeof parsed.xp === "number") state.xp = parsed.xp;
        if (parsed.status && typeof parsed.status === "object") state.status = parsed.status;
      }
    } catch (_) {}
    applyTheme();
    applySoundIcon();
  }

  function saveStorage() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          theme: state.theme,
          sound: state.sound,
          xp: state.xp,
          status: state.status,
        })
      );
    } catch (_) {}
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    $("icon-sun").classList.toggle("hidden", state.theme === "light");
    $("icon-moon").classList.toggle("hidden", state.theme === "dark");
  }

  function applySoundIcon() {
    $("icon-sound-on").classList.toggle("hidden", !state.sound);
    $("icon-sound-off").classList.toggle("hidden", state.sound);
  }

  // Deck Definitions
  function buildDecks() {
    const decks = [
      { id: "all", group: "Utama", name: "Semua Materi", filter: () => true },
      {
        id: "review",
        group: "Utama",
        name: "Perlu Diulang / Ragu",
        filter: (c) => state.status[c.id] === "again" || state.status[c.id] === "hard",
      },
    ];

    const cakupanOrder = [
      "Manajerial & Sosio Kultural",
      "Potensi / Psikologi",
      "Literasi Digital",
      "Preferensi Karir (RIASEC)",
    ];

    cakupanOrder.forEach((cak) => {
      decks.push({
        id: `cak:${cak}`,
        group: cak,
        name: `Semua ${cak}`,
        filter: (c) => c.cakupan === cak,
      });
      const subs = [];
      CARDS.forEach((c) => {
        if (c.cakupan === cak && c.sub && !subs.includes(c.sub)) subs.push(c.sub);
      });
      subs.forEach((sub) => {
        decks.push({
          id: `sub:${cak}::${sub}`,
          group: cak,
          name: sub,
          filter: (c) => c.cakupan === cak && c.sub === sub,
        });
      });
    });
    return decks;
  }

  function getDeckCards(deckId) {
    const decks = buildDecks();
    const d = decks.find((x) => x.id === deckId) || decks[0];
    return { deck: d, cards: CARDS.filter(d.filter) };
  }

  function startDeck(deckId, preserveShuffle = true) {
    state.deckId = deckId;
    const { deck, cards } = getDeckCards(deckId);
    let list = cards.map((c) => c.id);
    if (list.length === 0 && deckId === "review") {
      // Fallback to all if nothing to review
      state.deckId = "all";
      return startDeck("all", preserveShuffle);
    }
    if (preserveShuffle && state.shuffled) {
      list = shuffleArray(list);
    }
    state.queue = list;
    state.pos = 0;
    state.isFlipped = false;
    state.sessionReviewed = 0;
    state.sessionGood = 0;
    state.sessionXp = 0;
    state.combo = 0;
    state.maxCombo = 0;

    $("active-deck-name").textContent = deck.name;
    $("active-deck-sub").textContent = `${list.length} kartu`;
    render();
  }

  function shuffleArray(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function getCardById(id) {
    return CARDS[id - 1];
  }

  function render() {
    $("xp-value").textContent = state.xp;
    if (state.combo >= 2) {
      $("combo-chip").classList.remove("hidden");
      $("combo-value").textContent = `${state.combo}x`;
    } else {
      $("combo-chip").classList.add("hidden");
    }

    const totalMastered = Object.values(state.status).filter((v) => v === "good").length;
    $("mastery-counter").textContent = `Hafal: ${totalMastered}/${CARDS.length}`;

    if (state.pos >= state.queue.length) {
      showCompleteScreen();
      return;
    }

    elScene.classList.remove("hidden");
    elDock.classList.remove("hidden");
    elComplete.classList.add("hidden");

    const card = getCardById(state.queue[state.pos]);
    const total = state.queue.length;

    $("progress-counter").textContent = `Kartu ${state.pos + 1} / ${total}`;
    $("progress-fill").style.width = `${Math.round(((state.pos + 1) / total) * 100)}%`;

    // Front content
    const frontCat = $("front-cat-badge");
    frontCat.textContent = card.cakupan;
    frontCat.setAttribute("data-cat", card.cakupan);

    const subLabel = card.sub2 ? `${card.sub} · ${card.sub2}` : card.sub;
    $("front-sub-badge").textContent = subLabel || card.cakupan;
    $("back-sub-badge").textContent = subLabel || card.cakupan;
    $("card-num-badge").textContent = `#${card.num}`;
    $("back-num-badge").textContent = `#${card.num}`;

    const st = state.status[card.id] || "new";
    const stPill = $("card-status-pill");
    stPill.className = "status-pill " + (st === "good" ? "status-good" : st === "hard" ? "status-hard" : st === "again" ? "status-again" : "status-new");
    stPill.textContent = st === "good" ? "Hafal" : st === "hard" ? "Ragu" : st === "again" ? "Ulangi" : "Baru";

    const qEl = $("question-text");
    qEl.textContent = card.question;
    qEl.classList.toggle("is-long", card.question.length > 130);

    // Back content (DIRECT ANSWER ONLY, no distractors!)
    $("question-text").parentElement.scrollTop = 0;
    $("answer-question-mini").textContent = card.question;
    $("answer-text").textContent = card.answer;

    if (card.note) {
      $("note-box").classList.remove("hidden");
      $("note-text").textContent = card.note;
    } else {
      $("note-box").classList.add("hidden");
    }

    // Reset card transform/flip
    elCard.style.transform = "";
    elStampLeft.style.opacity = 0;
    elStampRight.style.opacity = 0;
    elCard.classList.toggle("is-flipped", state.isFlipped);
    elControlsFront.classList.toggle("hidden", state.isFlipped);
    elControlsBack.classList.toggle("hidden", !state.isFlipped);
  }

  function flipCard(forceState) {
    if (state.pos >= state.queue.length) return;
    state.isFlipped = typeof forceState === "boolean" ? forceState : !state.isFlipped;
    elCard.classList.toggle("is-flipped", state.isFlipped);
    elControlsFront.classList.toggle("hidden", state.isFlipped);
    elControlsBack.classList.toggle("hidden", !state.isFlipped);
    playTone("flip");
    vibrate(8);
  }

  function showXpToast(text) {
    elXpToast.textContent = text;
    elXpToast.classList.remove("show");
    void elXpToast.offsetWidth;
    elXpToast.classList.add("show");
  }

  function gradeCard(grade) {
    if (state.pos >= state.queue.length) return;
    const cardId = state.queue[state.pos];
    state.status[cardId] = grade;
    state.sessionReviewed += 1;

    if (grade === "good") {
      state.combo += 1;
      if (state.combo > state.maxCombo) state.maxCombo = state.combo;
      state.sessionGood += 1;
      const bonus = state.combo >= 5 ? 20 : state.combo >= 3 ? 15 : 10;
      state.xp += bonus;
      state.sessionXp += bonus;
      showXpToast(`+${bonus} XP${state.combo >= 3 ? " 🔥" : ""}`);
      playTone("good");
      vibrate([12, 24, 12]);
    } else if (grade === "again") {
      state.combo = 0;
      // Re-queue 3 cards later so user practices active recall!
      const insertAt = Math.min(state.pos + 4, state.queue.length);
      state.queue.splice(insertAt, 0, cardId);
      playTone("again");
      vibrate(15);
    } else {
      state.combo = 0;
      playTone("flip");
      vibrate(10);
    }

    saveStorage();
    state.isFlipped = false;
    state.pos += 1;
    render();
  }

  function prevCard() {
    if (state.pos > 0) {
      state.pos -= 1;
      state.isFlipped = false;
      render();
    }
  }

  function nextCard() {
    if (state.pos < state.queue.length - 1) {
      state.pos += 1;
      state.isFlipped = false;
      render();
    }
  }

  function showCompleteScreen() {
    elScene.classList.add("hidden");
    elDock.classList.add("hidden");
    elComplete.classList.remove("hidden");

    $("c-reviewed").textContent = state.sessionReviewed;
    $("c-mastered").textContent = state.sessionGood;
    $("c-xp").textContent = `+${state.sessionXp}`;
    $("c-combo").textContent = `${state.maxCombo}x`;

    const weakCount = CARDS.filter((c) => state.status[c.id] === "again" || state.status[c.id] === "hard").length;
    const btnWeak = $("btn-review-weak");
    btnWeak.classList.toggle("hidden", weakCount === 0);
    if (weakCount > 0) btnWeak.textContent = `Ulangi yang Belum Hafal (${weakCount})`;

    playTone("win");
    launchConfetti();
  }

  // Confetti animation
  function launchConfetti() {
    const canvas = $("confetti-canvas");
    const ctx = canvas.getContext("2d");
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const colors = ["#4f46e5", "#10b981", "#f59e0b", "#e11d48", "#38bdf8"];
    const parts = Array.from({ length: 90 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * 140,
      w: 7 + Math.random() * 6,
      h: 5 + Math.random() * 5,
      vx: (Math.random() - 0.5) * 4,
      vy: 2.8 + Math.random() * 4.5,
      rot: Math.random() * 360,
      vrot: (Math.random() - 0.5) * 10,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));

    let frames = 0;
    function tick() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      parts.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate((p.rot * Math.PI) / 180);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      });
      frames += 1;
      if (frames < 140) requestAnimationFrame(tick);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    requestAnimationFrame(tick);
  }

  // Touch swipe physics on flashcard
  let touchStartX = 0;
  let touchStartY = 0;
  let dragDx = 0;
  let isDragging = false;

  elCard.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
    dragDx = 0;
    isDragging = false;
  }, { passive: true });

  elCard.addEventListener("touchmove", (e) => {
    if (!state.isFlipped || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - touchStartX;
    const dy = e.touches[0].clientY - touchStartY;
    if (!isDragging && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      isDragging = true;
      elCard.classList.add("dragging");
    }
    if (!isDragging) return;
    dragDx = dx;
    const rot = Math.max(-14, Math.min(14, dx * 0.05));
    elCard.style.transform = `rotateY(180deg) translateX(${-dx}px) rotate(${rot}deg)`;
    const progress = Math.min(1, Math.abs(dx) / 95);
    if (dx < 0) {
      elStampLeft.style.opacity = progress;
      elStampRight.style.opacity = 0;
    } else {
      elStampRight.style.opacity = progress;
      elStampLeft.style.opacity = 0;
    }
  }, { passive: true });

  elCard.addEventListener("touchend", () => {
    if (!isDragging) return;
    elCard.classList.remove("dragging");
    if (dragDx > 95) {
      gradeCard("good");
    } else if (dragDx < -95) {
      gradeCard("again");
    } else {
      elCard.style.transform = "";
      elStampLeft.style.opacity = 0;
      elStampRight.style.opacity = 0;
    }
    isDragging = false;
    dragDx = 0;
  });

  // Click / Tap card to flip (ignore if drag happened)
  elCard.addEventListener("click", (e) => {
    if (Math.abs(dragDx) > 8) return;
    if (e.target.closest("button")) return;
    flipCard();
  });

  // Deck Modal
  function openDecksModal() {
    const decks = buildDecks();
    const listEl = $("deck-list");
    listEl.innerHTML = "";
    let lastGroup = "";

    decks.forEach((d) => {
      const cards = CARDS.filter(d.filter);
      if (d.id === "review" && cards.length === 0) return;

      if (d.group !== lastGroup) {
        lastGroup = d.group;
        const lbl = document.createElement("div");
        lbl.className = "deck-group-label";
        lbl.textContent = d.group;
        listEl.appendChild(lbl);
      }

      const mastered = cards.filter((c) => state.status[c.id] === "good").length;
      const pct = cards.length ? Math.round((mastered / cards.length) * 100) : 0;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `deck-item${state.deckId === d.id ? " active" : ""}`;
      btn.innerHTML = `
        <div class="deck-item-top">
          <span class="deck-item-name">${escapeHtml(d.name)}</span>
          <span class="deck-item-count">${mastered}/${cards.length} (${pct}%)</span>
        </div>
        <div class="deck-mini-bar"><div class="deck-mini-fill" style="width:${pct}%"></div></div>
      `;
      btn.addEventListener("click", () => {
        $("modal-decks").classList.add("hidden");
        startDeck(d.id);
      });
      listEl.appendChild(btn);
    });

    $("modal-decks").classList.remove("hidden");
  }

  // Search Modal
  function openSearchModal() {
    $("modal-search").classList.remove("hidden");
    $("search-input").value = "";
    renderSearchResults("");
    setTimeout(() => $("search-input").focus(), 50);
  }

  function renderSearchResults(q) {
    const resEl = $("search-results");
    const term = q.trim().toLowerCase();
    const matches = term
      ? CARDS.filter(
          (c) =>
            c.question.toLowerCase().includes(term) ||
            c.answer.toLowerCase().includes(term) ||
            c.sub.toLowerCase().includes(term) ||
            String(c.num) === term
        ).slice(0, 60)
      : CARDS.slice(0, 40);

    resEl.innerHTML = "";
    if (matches.length === 0) {
      resEl.innerHTML = `<p style="text-align:center;color:var(--text-soft);font-size:0.9rem;">Tidak ada soal yang cocok dengan "${escapeHtml(q)}".</p>`;
      return;
    }
    matches.forEach((c) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "search-item";
      btn.innerHTML = `
        <div class="search-meta">${escapeHtml(c.cakupan)} · ${escapeHtml(c.sub)} · #${c.num}</div>
        <p class="search-q">${escapeHtml(c.question)}</p>
        <p class="search-a">✓ ${escapeHtml(c.answer)}</p>
      `;
      btn.addEventListener("click", () => {
        $("modal-search").classList.add("hidden");
        // Jump to card in "all" or current deck
        let idx = state.queue.indexOf(c.id);
        if (idx === -1) {
          state.shuffled = false;
          $("btn-shuffle").classList.remove("active");
          startDeck("all", false);
          idx = state.queue.indexOf(c.id);
        }
        state.pos = Math.max(0, idx);
        state.isFlipped = false;
        render();
      });
      resEl.appendChild(btn);
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Event Bindings
  $("btn-flip").addEventListener("click", () => flipCard(true));
  $("btn-prev").addEventListener("click", prevCard);
  $("btn-next").addEventListener("click", nextCard);
  $("btn-again").addEventListener("click", () => gradeCard("again"));
  $("btn-hard").addEventListener("click", () => gradeCard("hard"));
  $("btn-good").addEventListener("click", () => gradeCard("good"));

  $("btn-decks").addEventListener("click", openDecksModal);
  $("btn-search").addEventListener("click", openSearchModal);
  $("search-input").addEventListener("input", (e) => renderSearchResults(e.target.value));

  $("btn-shuffle").addEventListener("click", () => {
    state.shuffled = !state.shuffled;
    $("btn-shuffle").classList.toggle("active", state.shuffled);
    startDeck(state.deckId);
  });

  $("btn-sound").addEventListener("click", () => {
    state.sound = !state.sound;
    applySoundIcon();
    saveStorage();
    if (state.sound) playTone("flip");
  });

  $("btn-theme").addEventListener("click", () => {
    state.theme = state.theme === "light" ? "dark" : "light";
    applyTheme();
    saveStorage();
  });

  $("btn-restart-deck").addEventListener("click", () => startDeck(state.deckId));
  $("btn-review-weak").addEventListener("click", () => startDeck("review"));
  $("btn-choose-another").addEventListener("click", openDecksModal);

  $("btn-reset-progress").addEventListener("click", () => {
    if (confirm("Yakin reset semua progres hafalan & XP yang tersimpan?")) {
      state.xp = 0;
      state.status = {};
      saveStorage();
      $("modal-decks").classList.add("hidden");
      startDeck("all");
    }
  });

  document.querySelectorAll(".modal-close").forEach((b) => {
    b.addEventListener("click", () => $(b.dataset.close).classList.add("hidden"));
  });
  document.querySelectorAll(".modal-backdrop").forEach((m) => {
    m.addEventListener("click", (e) => {
      if (e.target === m) m.classList.add("hidden");
    });
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    const searchOpen = !$("modal-search").classList.contains("hidden");
    const decksOpen = !$("modal-decks").classList.contains("hidden");
    if (e.key === "Escape") {
      $("modal-search").classList.add("hidden");
      $("modal-decks").classList.add("hidden");
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openSearchModal();
      return;
    }
    if (searchOpen || decksOpen || document.activeElement.tagName === "INPUT") return;

    if (e.code === "Space" || e.key === "Enter") {
      e.preventDefault();
      flipCard();
    } else if (e.key === "ArrowLeft") {
      if (state.isFlipped) gradeCard("again");
      else prevCard();
    } else if (e.key === "ArrowRight") {
      if (state.isFlipped) gradeCard("good");
      else nextCard();
    } else if (e.key === "1" && state.isFlipped) {
      gradeCard("again");
    } else if (e.key === "2" && state.isFlipped) {
      gradeCard("hard");
    } else if (e.key === "3" && state.isFlipped) {
      gradeCard("good");
    } else if (e.key.toLowerCase() === "s") {
      $("btn-shuffle").click();
    } else if (e.key.toLowerCase() === "m") {
      $("btn-sound").click();
    }
  });

  // Init
  loadStorage();
  startDeck("all", false);
})();
