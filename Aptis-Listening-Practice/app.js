const STORAGE_KEY = "aptis_listening_progress_v1";

const state = {
  tests: [],
  currentTestIdx: 0,
  currentQuestionIdx: 0,
  partFilter: "all", // "all" | "part1" | "part2" | "part3" | "part4"
  mode: "practice", // "practice" | "exam"
  limitPlays: false,
  answers: {},      // { [testId]: { [qNum]: value } }
  submitted: {},    // { [testId]: boolean }
  playCounts: {},   // { [audioPath]: number }
  showTranscript: false,
  showTranslation: false,
  activeAudio: null,
  activeAudioKey: null,
  playbackRate: 1,
};

const els = {
  testSelect: document.getElementById("testSelect"),
  btnPractice: document.getElementById("btnPractice"),
  btnExam: document.getElementById("btnExam"),
  limitPlaysToggle: document.getElementById("limitPlaysToggle"),
  testTitle: document.getElementById("testTitle"),
  testProgressText: document.getElementById("testProgressText"),
  btnSubmitExam: document.getElementById("btnSubmitExam"),
  btnResetTest: document.getElementById("btnResetTest"),
  questionNav: document.getElementById("questionNav"),
  examSummary: document.getElementById("examSummary"),
  questionCard: document.getElementById("questionCard"),
  btnPrev: document.getElementById("btnPrev"),
  btnNext: document.getElementById("btnNext"),
  qCounter: document.getElementById("qCounter"),
  partFilter: document.getElementById("partFilter"),
};

function getVisibleQuestionIndices(test) {
  if (!test || !test.questions) return [];
  return test.questions
    .map((q, idx) => ({ q, idx }))
    .filter(({ q }) => {
      if (state.partFilter === "part1") return q.number >= 1 && q.number <= 13;
      if (state.partFilter === "part2") return q.number === 14;
      if (state.partFilter === "part3") return q.number === 15;
      if (state.partFilter === "part4") return q.number >= 16;
      return true;
    })
    .map(({ idx }) => idx);
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved.answers) state.answers = saved.answers;
    if (saved.submitted) state.submitted = saved.submitted;
    if (typeof saved.currentTestIdx === "number") state.currentTestIdx = saved.currentTestIdx;
    if (typeof saved.currentQuestionIdx === "number") state.currentQuestionIdx = saved.currentQuestionIdx;
    if (saved.mode === "practice" || saved.mode === "exam") state.mode = saved.mode;
    if (typeof saved.limitPlays === "boolean") state.limitPlays = saved.limitPlays;
    if (["all", "part1", "part2", "part3", "part4"].includes(saved.partFilter)) state.partFilter = saved.partFilter;
  } catch (e) {
    console.warn("Could not load saved state:", e);
  }
}

function saveState() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        answers: state.answers,
        submitted: state.submitted,
        currentTestIdx: state.currentTestIdx,
        currentQuestionIdx: state.currentQuestionIdx,
        partFilter: state.partFilter,
        mode: state.mode,
        limitPlays: state.limitPlays,
      })
    );
  } catch (e) {
    console.warn("Could not save state:", e);
  }
}

function stopCurrentAudio() {
  if (state.activeAudio) {
    state.activeAudio.pause();
    state.activeAudio = null;
    state.activeAudioKey = null;
  }
}

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function getTestAnswers(testId) {
  if (!state.answers[testId]) state.answers[testId] = {};
  return state.answers[testId];
}

function isQuestionAnswered(testId, q) {
  const ans = getTestAnswers(testId)[q.number];
  if (q.type === "mcq") return ans === 0 || ans === 1 || ans === 2;
  if (q.type === "double_mcq") return Array.isArray(ans) && ans.some((v) => v === 0 || v === 1 || v === 2);
  if (q.type === "matching") return Array.isArray(ans) && ans.some((v) => v && v.length > 0);
  if (q.type === "opinions") return Array.isArray(ans) && ans.some((v) => v && v.length > 0);
  return false;
}

function evaluateQuestion(testId, q) {
  const ans = getTestAnswers(testId)[q.number];
  if (!isQuestionAnswered(testId, q)) return null;
  if (q.type === "mcq") {
    return ans === q.answer;
  }
  if (q.type === "double_mcq") {
    const arr = Array.isArray(ans) ? ans : [];
    const allFilled = q.subquestions.every((_, idx) => arr[idx] === 0 || arr[idx] === 1 || arr[idx] === 2);
    if (!allFilled) return null;
    return q.subquestions.every((sq, idx) => arr[idx] === sq.answer);
  }
  if (q.type === "matching") {
    const arr = Array.isArray(ans) ? ans : [];
    const allFilled = q.items.every((_, idx) => Boolean(arr[idx]));
    if (!allFilled) return null;
    return q.items.every((it, idx) => arr[idx] === it.answer);
  }
  if (q.type === "opinions") {
    const arr = Array.isArray(ans) ? ans : [];
    const allFilled = q.statements.every((_, idx) => Boolean(arr[idx]));
    if (!allFilled) return null;
    return q.statements.every((st, idx) => arr[idx] === st.answer);
  }
  return null;
}

function showFeedbackForCurrentTest(testId) {
  return state.mode === "practice" || Boolean(state.submitted[testId]);
}

function buildAudioPlayer(audioSrc, compact = false) {
  const wrap = document.createElement("div");
  wrap.className = `audio-player${compact ? " compact" : ""}`;

  const row = document.createElement("div");
  row.className = "audio-row";

  const playBtn = document.createElement("button");
  playBtn.type = "button";
  playBtn.className = "play-btn";
  playBtn.textContent = "▶";
  playBtn.setAttribute("aria-label", "Phát / Tạm dừng");

  const seek = document.createElement("input");
  seek.type = "range";
  seek.className = "seek-bar";
  seek.min = "0";
  seek.max = "100";
  seek.value = "0";
  seek.step = "0.1";

  const timeLbl = document.createElement("span");
  timeLbl.className = "time-label";
  timeLbl.textContent = "00:00 / 00:00";

  row.append(playBtn, seek, timeLbl);

  const meta = document.createElement("div");
  meta.className = "audio-meta";

  const countSpan = document.createElement("span");
  const updatePlayCountLabel = () => {
    const c = state.playCounts[audioSrc] || 0;
    if (state.limitPlays) {
      countSpan.textContent = `Đã nghe: ${c} / 2 lần`;
      if (c >= 2 && state.activeAudioKey !== audioSrc) {
        playBtn.disabled = true;
      }
    } else {
      countSpan.textContent = `Đã nghe: ${c} lần`;
      playBtn.disabled = false;
    }
  };
  updatePlayCountLabel();

  const speedWrap = document.createElement("div");
  speedWrap.className = "speed-btns";
  [0.75, 1, 1.25].forEach((spd) => {
    const sb = document.createElement("button");
    sb.type = "button";
    sb.className = `speed-btn${state.playbackRate === spd ? " active" : ""}`;
    sb.textContent = `${spd}x`;
    sb.addEventListener("click", () => {
      state.playbackRate = spd;
      document.querySelectorAll(".speed-btn").forEach((b) => {
        b.classList.toggle("active", b.textContent === `${spd}x`);
      });
      if (state.activeAudio) state.activeAudio.playbackRate = spd;
    });
    speedWrap.appendChild(sb);
  });

  meta.append(countSpan, speedWrap);
  wrap.append(row, meta);

  const audio = new Audio(audioSrc);
  audio.preload = "metadata";
  let countedThisPlay = false;

  audio.addEventListener("loadedmetadata", () => {
    timeLbl.textContent = `00:00 / ${formatTime(audio.duration)}`;
  });

  audio.addEventListener("timeupdate", () => {
    if (audio.duration) {
      seek.value = String((audio.currentTime / audio.duration) * 100);
      timeLbl.textContent = `${formatTime(audio.currentTime)} / ${formatTime(audio.duration)}`;
    }
  });

  audio.addEventListener("ended", () => {
    playBtn.textContent = "▶";
    countedThisPlay = false;
    if (state.activeAudio === audio) {
      state.activeAudio = null;
      state.activeAudioKey = null;
    }
    updatePlayCountLabel();
  });

  seek.addEventListener("input", () => {
    if (audio.duration) {
      audio.currentTime = (Number(seek.value) / 100) * audio.duration;
    }
  });

  playBtn.addEventListener("click", () => {
    if (audio.paused) {
      const c = state.playCounts[audioSrc] || 0;
      if (state.limitPlays && !countedThisPlay && c >= 2) {
        updatePlayCountLabel();
        return;
      }
      if (state.activeAudio && state.activeAudio !== audio) {
        stopCurrentAudio();
        document.querySelectorAll(".play-btn").forEach((b) => (b.textContent = "▶"));
      }
      audio.playbackRate = state.playbackRate;
      audio.play().catch((err) => console.warn("Audio play error:", err));
      playBtn.textContent = "⏸";
      state.activeAudio = audio;
      state.activeAudioKey = audioSrc;
      if (!countedThisPlay) {
        countedThisPlay = true;
        state.playCounts[audioSrc] = (state.playCounts[audioSrc] || 0) + 1;
        updatePlayCountLabel();
      }
    } else {
      audio.pause();
      playBtn.textContent = "▶";
    }
  });

  return wrap;
}

function renderTestSelect() {
  els.testSelect.innerHTML = "";
  state.tests.forEach((t, idx) => {
    const total = t.questions.length;
    const done = t.questions.filter((q) => isQuestionAnswered(t.id, q)).length;
    const opt = document.createElement("option");
    opt.value = String(idx);
    opt.textContent = `${t.name} (${done}/${total})`;
    if (idx === state.currentTestIdx) opt.selected = true;
    els.testSelect.appendChild(opt);
  });
}

function renderQuestionNav() {
  const test = state.tests[state.currentTestIdx];
  const showFb = showFeedbackForCurrentTest(test.id);
  const visibleIndices = getVisibleQuestionIndices(test);
  els.questionNav.innerHTML = "";

  if (els.partFilter) {
    els.partFilter.querySelectorAll(".part-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.part === state.partFilter);
    });
  }

  const totalCount = test.questions.length;
  const answeredCount = test.questions.filter((q) => isQuestionAnswered(test.id, q)).length;

  visibleIndices.forEach((idx) => {
    const q = test.questions[idx];
    const answered = isQuestionAnswered(test.id, q);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "q-pill";
    btn.textContent = String(q.number);
    if (idx === state.currentQuestionIdx) btn.classList.add("active");

    if (showFb) {
      const ev = evaluateQuestion(test.id, q);
      if (ev === true) btn.classList.add("correct");
      else if (ev === false) btn.classList.add("wrong");
      else if (answered) btn.classList.add("answered");
    } else if (answered) {
      btn.classList.add("answered");
    }

    btn.addEventListener("click", () => {
      stopCurrentAudio();
      state.currentQuestionIdx = idx;
      saveState();
      render();
    });
    els.questionNav.appendChild(btn);
  });

  els.testTitle.textContent = test.name;
  els.testProgressText.textContent = `${answeredCount} / ${totalCount} câu đã trả lời`;
}

function renderExamSummary() {
  const test = state.tests[state.currentTestIdx];
  if (state.mode !== "exam" || !state.submitted[test.id]) {
    els.examSummary.classList.add("hidden");
    return;
  }
  let qCorrect = 0;
  let subCorrect = 0;
  let subTotal = 0;
  const ansMap = getTestAnswers(test.id);

  test.questions.forEach((q) => {
    if (evaluateQuestion(test.id, q) === true) qCorrect++;
    if (q.type === "mcq") {
      subTotal += 1;
      if (ansMap[q.number] === q.answer) subCorrect += 1;
    } else if (q.type === "double_mcq") {
      subTotal += q.subquestions.length;
      const arr = Array.isArray(ansMap[q.number]) ? ansMap[q.number] : [];
      q.subquestions.forEach((sq, i) => {
        if (arr[i] === sq.answer) subCorrect += 1;
      });
    } else if (q.type === "matching") {
      subTotal += q.items.length;
      const arr = Array.isArray(ansMap[q.number]) ? ansMap[q.number] : [];
      q.items.forEach((it, i) => {
        if (arr[i] === it.answer) subCorrect += 1;
      });
    } else if (q.type === "opinions") {
      subTotal += q.statements.length;
      const arr = Array.isArray(ansMap[q.number]) ? ansMap[q.number] : [];
      q.statements.forEach((st, i) => {
        if (arr[i] === st.answer) subCorrect += 1;
      });
    }
  });

  els.examSummary.classList.remove("hidden");
  els.examSummary.innerHTML = `
    <h3>Kết quả ${test.name}</h3>
    <p style="margin:0;">
      Đúng hoàn toàn: <strong>${qCorrect} / ${test.questions.length} câu</strong> &nbsp;|&nbsp;
      Tổng ý đúng (tính cả ý nhỏ câu 14–17): <strong>${subCorrect} / ${subTotal}</strong>
    </p>
  `;
}

function renderTranscriptBlock(q) {
  const test = state.tests[state.currentTestIdx];
  if (!showFeedbackForCurrentTest(test.id)) return null;

  const box = document.createElement("div");
  box.className = "study-tools";

  const toggles = document.createElement("div");
  toggles.className = "study-toggles";

  const btnTr = document.createElement("button");
  btnTr.type = "button";
  btnTr.className = "btn btn-secondary";
  btnTr.textContent = state.showTranscript ? "Ẩn Transcript" : "Hiện Transcript";
  btnTr.addEventListener("click", () => {
    state.showTranscript = !state.showTranscript;
    renderCurrentQuestion();
  });

  const btnVi = document.createElement("button");
  btnVi.type = "button";
  btnVi.className = "btn btn-secondary";
  btnVi.textContent = state.showTranslation ? "Ẩn Dịch tiếng Việt" : "Hiện Dịch tiếng Việt";
  btnVi.addEventListener("click", () => {
    state.showTranslation = !state.showTranslation;
    renderCurrentQuestion();
  });

  toggles.append(btnTr, btnVi);
  box.appendChild(toggles);

  if (state.showTranscript) {
    const trBox = document.createElement("div");
    trBox.className = "transcript-box";
    trBox.innerHTML = "<h4>Transcript (Audio Script)</h4>";

    if (q.type === "matching") {
      q.items.forEach((it) => {
        const subTitle = document.createElement("div");
        subTitle.style.fontWeight = "700";
        subTitle.style.marginTop = "8px";
        subTitle.textContent = `${it.label} (${it.answer}):`;
        trBox.appendChild(subTitle);
        it.speakers.forEach((s) => {
          const p = document.createElement("p");
          p.className = "turn-line";
          const isW = s.speaker.toLowerCase().includes("woman");
          p.innerHTML = `<span class="speaker-tag${isW ? " woman" : ""}">${s.speaker}</span>${escapeHtml(s.text)}`;
          trBox.appendChild(p);
        });
      });
    } else {
      q.speakers.forEach((s) => {
        const p = document.createElement("p");
        p.className = "turn-line";
        const isW = s.speaker.toLowerCase().includes("woman");
        p.innerHTML = `<span class="speaker-tag${isW ? " woman" : ""}">${s.speaker}</span>${escapeHtml(s.text)}`;
        trBox.appendChild(p);
      });
    }
    box.appendChild(trBox);
  }

  if (state.showTranslation) {
    const viBox = document.createElement("div");
    viBox.className = "transcript-box";
    viBox.innerHTML = "<h4>Bản dịch tiếng Việt</h4>";
    if (q.type === "matching") {
      q.items.forEach((it) => {
        const p = document.createElement("p");
        p.className = "turn-line";
        p.innerHTML = `<strong>${it.label}:</strong> ${escapeHtml(it.translation || "")}`;
        viBox.appendChild(p);
      });
    } else {
      const p = document.createElement("p");
      p.className = "translation-text";
      p.textContent = q.translation || "";
      viBox.appendChild(p);
    }
    box.appendChild(viBox);
  }

  return box;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderCurrentQuestion() {
  const test = state.tests[state.currentTestIdx];
  const q = test.questions[state.currentQuestionIdx];
  const ansMap = getTestAnswers(test.id);
  const showFb = showFeedbackForCurrentTest(test.id);

  els.questionCard.innerHTML = "";

  const header = document.createElement("div");
  header.className = "q-header";
  const typeLabel =
    q.type === "mcq"
      ? "Part 1 • Trắc nghiệm (A / B / C)"
      : q.type === "matching"
      ? "Part 2 • Nối 4 người nói"
      : q.type === "opinions"
      ? "Part 3 • Thảo luận (Man / Woman / Both)"
      : "Part 4 • Nghe đoạn dài (2 câu hỏi)";
  header.innerHTML = `
    <span class="q-badge">Question ${q.number} of ${test.questions.length}</span>
    <span class="q-part-label">${typeLabel}</span>
  `;

  const promptEl = document.createElement("p");
  promptEl.className = "q-prompt";
  promptEl.textContent = q.prompt;

  els.questionCard.append(header, promptEl);

  if (q.type === "mcq") {
    els.questionCard.appendChild(buildAudioPlayer(q.audio));

    const optsWrap = document.createElement("div");
    optsWrap.className = "options-list";
    const letters = ["A", "B", "C"];
    const selected = ansMap[q.number];
    const hasSelected = selected === 0 || selected === 1 || selected === 2;

    q.options.forEach((optText, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-card";

      let statusTxt = "";
      if (selected === idx) btn.classList.add("selected");
      if (showFb && hasSelected) {
        if (idx === q.answer) {
          btn.classList.add("correct");
          statusTxt = "✓";
        } else if (selected === idx && idx !== q.answer) {
          btn.classList.add("wrong");
          statusTxt = "✗";
        }
      }

      btn.innerHTML = `
        <span class="option-letter">${letters[idx]}</span>
        <span class="option-text">${escapeHtml(optText)}</span>
        <span class="option-status">${statusTxt}</span>
      `;

      btn.addEventListener("click", () => {
        if (state.mode === "exam" && state.submitted[test.id]) return;
        ansMap[q.number] = idx;
        saveState();
        renderQuestionNav();
        renderTestSelect();
        renderCurrentQuestion();
      });

      optsWrap.appendChild(btn);
    });

    els.questionCard.appendChild(optsWrap);
  } else if (q.type === "double_mcq") {
    els.questionCard.appendChild(buildAudioPlayer(q.audio));

    const listWrap = document.createElement("div");
    listWrap.className = "subq-list";
    const letters = ["A", "B", "C"];
    const currentArr = Array.isArray(ansMap[q.number]) ? ansMap[q.number] : [null, null];

    q.subquestions.forEach((sq, subIdx) => {
      const block = document.createElement("div");
      block.className = "subq-block";

      const sqTitle = document.createElement("p");
      sqTitle.className = "subq-title";
      sqTitle.textContent = `Câu ${q.number}.${subIdx + 1}: ${sq.prompt}`;
      block.appendChild(sqTitle);

      const optsWrap = document.createElement("div");
      optsWrap.className = "options-list";
      const selected = currentArr[subIdx];
      const hasSelected = selected === 0 || selected === 1 || selected === 2;

      sq.options.forEach((optText, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "option-card";

        let statusTxt = "";
        if (selected === idx) btn.classList.add("selected");
        if (showFb && hasSelected) {
          if (idx === sq.answer) {
            btn.classList.add("correct");
            statusTxt = "✓";
          } else if (selected === idx && idx !== sq.answer) {
            btn.classList.add("wrong");
            statusTxt = "✗";
          }
        }

        btn.innerHTML = `
          <span class="option-letter">${letters[idx]}</span>
          <span class="option-text">${escapeHtml(optText)}</span>
          <span class="option-status">${statusTxt}</span>
        `;

        btn.addEventListener("click", () => {
          if (state.mode === "exam" && state.submitted[test.id]) return;
          const nextArr = Array.isArray(ansMap[q.number]) ? [...ansMap[q.number]] : [null, null];
          nextArr[subIdx] = idx;
          ansMap[q.number] = nextArr;
          saveState();
          renderQuestionNav();
          renderTestSelect();
          renderCurrentQuestion();
        });

        optsWrap.appendChild(btn);
      });

      block.appendChild(optsWrap);
      listWrap.appendChild(block);
    });

    els.questionCard.appendChild(listWrap);
  } else if (q.type === "matching") {
    const wrap = document.createElement("div");
    wrap.className = "matching-list";
    const currentArr = Array.isArray(ansMap[q.number]) ? ansMap[q.number] : ["", "", "", ""];

    q.items.forEach((it, idx) => {
      const row = document.createElement("div");
      row.className = "matching-row";

      row.appendChild(buildAudioPlayer(it.audio, true));

      const ctrl = document.createElement("div");
      ctrl.className = "matching-controls";

      const lbl = document.createElement("span");
      lbl.className = "matching-label";
      lbl.textContent = it.label;

      const sel = document.createElement("select");
      const emptyOpt = document.createElement("option");
      emptyOpt.value = "";
      emptyOpt.textContent = "-- Chọn đáp án --";
      sel.appendChild(emptyOpt);

      q.choices.forEach((ch) => {
        const o = document.createElement("option");
        o.value = ch;
        o.textContent = ch;
        if (currentArr[idx] === ch) o.selected = true;
        sel.appendChild(o);
      });

      if (state.mode === "exam" && state.submitted[test.id]) {
        sel.disabled = true;
      }

      sel.addEventListener("change", () => {
        const nextArr = Array.isArray(ansMap[q.number]) ? [...ansMap[q.number]] : ["", "", "", ""];
        nextArr[idx] = sel.value;
        ansMap[q.number] = nextArr;
        saveState();
        renderQuestionNav();
        renderTestSelect();
        renderCurrentQuestion();
      });

      ctrl.append(lbl, sel);

      if (showFb && currentArr[idx]) {
        const fb = document.createElement("span");
        const ok = currentArr[idx] === it.answer;
        fb.className = `inline-feedback ${ok ? "ok" : "bad"}`;
        fb.textContent = ok ? "✓ Chính xác" : `✗ Đáp án đúng: ${it.answer}`;
        ctrl.appendChild(fb);
      }

      row.appendChild(ctrl);
      wrap.appendChild(row);
    });

    els.questionCard.appendChild(wrap);
  } else if (q.type === "opinions") {
    els.questionCard.appendChild(buildAudioPlayer(q.audio));

    const wrap = document.createElement("div");
    wrap.className = "opinions-list";
    const currentArr = Array.isArray(ansMap[q.number]) ? ansMap[q.number] : ["", "", "", ""];

    q.statements.forEach((st, idx) => {
      const row = document.createElement("div");
      row.className = "opinion-row";

      const txt = document.createElement("span");
      txt.className = "opinion-text";
      txt.textContent = st.text;

      const sel = document.createElement("select");
      ["", "Man", "Woman", "Both"].forEach((val) => {
        const o = document.createElement("option");
        o.value = val;
        o.textContent = val || "-- Chọn --";
        if (currentArr[idx] === val) o.selected = true;
        sel.appendChild(o);
      });

      if (state.mode === "exam" && state.submitted[test.id]) {
        sel.disabled = true;
      }

      sel.addEventListener("change", () => {
        const nextArr = Array.isArray(ansMap[q.number]) ? [...ansMap[q.number]] : ["", "", "", ""];
        nextArr[idx] = sel.value;
        ansMap[q.number] = nextArr;
        saveState();
        renderQuestionNav();
        renderTestSelect();
        renderCurrentQuestion();
      });

      row.append(txt, sel);

      if (showFb && currentArr[idx]) {
        const fb = document.createElement("span");
        const ok = currentArr[idx] === st.answer;
        fb.className = `inline-feedback ${ok ? "ok" : "bad"}`;
        fb.textContent = ok ? "✓" : `✗ (${st.answer})`;
        row.appendChild(fb);
      }

      wrap.appendChild(row);
    });

    els.questionCard.appendChild(wrap);
  }

  const studyBlock = renderTranscriptBlock(q);
  if (studyBlock) els.questionCard.appendChild(studyBlock);

  const visibleIndices = getVisibleQuestionIndices(test);
  const posInVisible = visibleIndices.indexOf(state.currentQuestionIdx);
  els.qCounter.textContent = `Câu ${q.number} / ${test.questions.length}`;
  els.btnPrev.disabled = posInVisible <= 0;
  els.btnNext.disabled = posInVisible === -1 || posInVisible >= visibleIndices.length - 1;
}

function renderModeControls() {
  const test = state.tests[state.currentTestIdx];
  els.btnPractice.classList.toggle("active", state.mode === "practice");
  els.btnExam.classList.toggle("active", state.mode === "exam");
  els.limitPlaysToggle.checked = state.limitPlays;

  if (state.mode === "exam" && !state.submitted[test.id]) {
    els.btnSubmitExam.classList.remove("hidden");
  } else {
    els.btnSubmitExam.classList.add("hidden");
  }
}

function render() {
  if (!state.tests.length) return;
  renderModeControls();
  renderTestSelect();
  renderQuestionNav();
  renderExamSummary();
  renderCurrentQuestion();
}

function bindEvents() {
  els.testSelect.addEventListener("change", (e) => {
    stopCurrentAudio();
    state.currentTestIdx = Number(e.target.value);
    const vis = getVisibleQuestionIndices(state.tests[state.currentTestIdx]);
    state.currentQuestionIdx = vis.length ? vis[0] : 0;
    saveState();
    render();
  });

  if (els.partFilter) {
    els.partFilter.querySelectorAll(".part-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        stopCurrentAudio();
        state.partFilter = btn.dataset.part || "all";
        const vis = getVisibleQuestionIndices(state.tests[state.currentTestIdx]);
        if (vis.length && !vis.includes(state.currentQuestionIdx)) {
          state.currentQuestionIdx = vis[0];
        }
        saveState();
        render();
      });
    });
  }

  els.btnPractice.addEventListener("click", () => {
    state.mode = "practice";
    saveState();
    render();
  });

  els.btnExam.addEventListener("click", () => {
    state.mode = "exam";
    saveState();
    render();
  });

  els.limitPlaysToggle.addEventListener("change", (e) => {
    state.limitPlays = e.target.checked;
    saveState();
    renderCurrentQuestion();
  });

  els.btnSubmitExam.addEventListener("click", () => {
    const test = state.tests[state.currentTestIdx];
    state.submitted[test.id] = true;
    saveState();
    render();
  });

  els.btnResetTest.addEventListener("click", () => {
    stopCurrentAudio();
    const test = state.tests[state.currentTestIdx];
    state.answers[test.id] = {};
    state.submitted[test.id] = false;
    test.questions.forEach((q) => {
      if (q.audio) delete state.playCounts[q.audio];
      if (q.items) q.items.forEach((it) => delete state.playCounts[it.audio]);
    });
    state.currentQuestionIdx = 0;
    saveState();
    render();
  });

  els.btnPrev.addEventListener("click", () => {
    const vis = getVisibleQuestionIndices(state.tests[state.currentTestIdx]);
    const pos = vis.indexOf(state.currentQuestionIdx);
    if (pos > 0) {
      stopCurrentAudio();
      state.currentQuestionIdx = vis[pos - 1];
      saveState();
      render();
    }
  });

  els.btnNext.addEventListener("click", () => {
    const vis = getVisibleQuestionIndices(state.tests[state.currentTestIdx]);
    const pos = vis.indexOf(state.currentQuestionIdx);
    if (pos !== -1 && pos < vis.length - 1) {
      stopCurrentAudio();
      state.currentQuestionIdx = vis[pos + 1];
      saveState();
      render();
    }
  });
}

const AUTH_KEY = "aptis_listening_unlocked_v1";
let appInitialized = false;

async function init() {
  if (appInitialized) return;
  appInitialized = true;
  loadState();
  bindEvents();
  try {
    const res = await fetch("data/tests.json");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.tests = data.tests || [];
    if (state.currentTestIdx >= state.tests.length) state.currentTestIdx = 0;
    const vis = getVisibleQuestionIndices(state.tests[state.currentTestIdx]);
    if (!vis.includes(state.currentQuestionIdx)) {
      state.currentQuestionIdx = vis.length ? vis[0] : 0;
    }
    render();
  } catch (err) {
    els.questionCard.innerHTML = `<div class="loading-state">Không tải được dữ liệu bài thi: ${escapeHtml(err.message)}</div>`;
  }
}

function setupAuthGate() {
  const authGate = document.getElementById("authGate");
  const appShell = document.getElementById("appShell");
  const authForm = document.getElementById("authForm");
  const authInput = document.getElementById("authInput");
  const authError = document.getElementById("authError");
  const authCard = authGate ? authGate.querySelector(".auth-card") : null;

  const unlock = () => {
    if (authGate) authGate.classList.add("hidden");
    if (appShell) appShell.classList.remove("hidden");
    init();
  };

  try {
    if (sessionStorage.getItem(AUTH_KEY) === "1") {
      unlock();
      return;
    }
  } catch (e) {
    // Ignore storage restriction
  }

  if (authInput) authInput.focus();
  if (!authForm) {
    unlock();
    return;
  }

  authForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = (authInput ? authInput.value : "").trim();
    if (val === atob("MjQxMg==")) {
      try {
        sessionStorage.setItem(AUTH_KEY, "1");
      } catch (err) {
        // Ignore
      }
      if (authError) authError.classList.add("hidden");
      unlock();
    } else {
      if (authError) {
        authError.textContent = "Mật khẩu không đúng. Vui lòng thử lại!";
        authError.classList.remove("hidden");
      }
      if (authInput) {
        authInput.value = "";
        authInput.focus();
      }
      if (authCard) {
        authCard.classList.remove("shake");
        void authCard.offsetWidth;
        authCard.classList.add("shake");
      }
    }
  });
}

setupAuthGate();
