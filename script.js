const loading = document.getElementById("loading-wrapper");
const page = document.getElementById("page");
const meter = document.getElementById("meter");
const accuracy = document.getElementById("accuracy");
const aiStatus = document.getElementById("ai-status");
const aiScore = document.getElementById("ai-score");
const aiMeterFill = document.getElementById("ai-meter-fill");
const recordToggle = document.getElementById("record-toggle");
const playRefBtn = document.getElementById("play-ref");
const recordLength = document.getElementById("record-length");
const analyzeBtn = document.getElementById("analyze");
const surahSelect = document.getElementById("surah-select");
const ayahSelect = document.getElementById("ayah-select");
const playSurahBtn = document.getElementById("play-surah");
const surahStatus = document.getElementById("surah-status");
const aiSurahSelect = document.getElementById("ai-surah-select");
const aiAyahSelect = document.getElementById("ai-ayah-select");
const ayahWordsEl = document.getElementById("ayah-words");

const referenceAudio = document.getElementById("reference-audio");
const surahAudio = document.getElementById("surah-audio");
const playAudioEl = surahAudio; // للقسم السفلي
const refAudioEl = referenceAudio || surahAudio; // للمرجعي، مع fallback عند الحاجة

[playAudioEl, refAudioEl].forEach((el) => {
  if (!el) return;
  // إزالة crossorigin لتفادي حجب CORS على بعض المتصفحات/المصادر
  el.removeAttribute?.("crossorigin");
  el.preload = "auto";
  el.oncanplay = null;
  el.onerror = null;
});
// ترتيب المصادر: محلي (الفاتحة فقط)
const surahSources = [
  {
    label: "محلي (الفاتحة فقط)",
    build: ({ surahNumber, ayahNumber }) => {
      if (surahNumber !== 1 || ayahNumber < 1 || ayahNumber > 7) return null;
      // مسار ثابت نسبي لجذر الموقع لتفادي اختلاف base
      return `audio/husary_${ayahNumber}.mp3`;
    },
  },
];

// إعدادات استدعاء الـ API الحقيقي (عدّل endpoint و/أو أضف رمز دخول إذا لزم)
const apiConfig = {
  endpoint: "", // مثال: "https://your-api.com/evaluate"
  timeoutMs: 15000,
  authToken: "", // ضع Bearer token إذا احتجت
};

let mediaRecorder;
let recordedChunks = [];
let recordedUrl;
let recordingStart;
let audioContext;
let analyser;
let levelData;
let levelRaf;
let lastRecordingBlob;

// فقط سورة الفاتحة
const ayahCounts = [7];

const surahs = [{ number: 1, nameAr: "الفاتحة", nameEn: "Al-Fātiḥah" }];

// تقسيم كلمات الفاتحة لتلوينها بعد التحليل
const fatihaWords = {
  1: ["بِسْمِ", "اللَّهِ", "الرَّحْمَٰنِ", "الرَّحِيمِ"],
  2: ["الْحَمْدُ", "لِلَّهِ", "رَبِّ", "الْعَالَمِينَ"],
  3: ["الرَّحْمَٰنِ", "الرَّحِيمِ"],
  4: ["مَالِكِ", "يَوْمِ", "الدِّينِ"],
  5: ["إِيَّاكَ", "نَعْبُدُ", "وَإِيَّاكَ", "نَسْتَعِينُ"],
  6: ["اهْدِنَا", "الصِّرَاطَ", "الْمُسْتَقِيمَ"],
  7: ["صِرَاطَ", "الَّذِينَ", "أَنْعَمْتَ", "عَلَيْهِمْ", "غَيْرِ", "الْمَغْضُوبِ", "عَلَيْهِمْ", "وَلَا", "الضَّالِّينَ"],
};

window.addEventListener("load", () => {
  setTimeout(() => {
    loading.classList.add("hidden");
    page.classList.add("ready");
  }, 500);
  buildSurahOptions();
  buildAyahOptions(surahSelect, ayahSelect);
  buildAyahOptions(aiSurahSelect, aiAyahSelect);
  renderAyahWords(Number(aiAyahSelect?.value || 1));
});

document.body.addEventListener("click", (event) => {
  const action = event.target.getAttribute("data-action");
  if (!action) return;

  if (action === "play") {
    pingMeter();
  }
});

function pingMeter() {
  const amount = Math.floor(Math.random() * 40) + 40;
  meter.style.width = `${amount}%`;
  accuracy.textContent = `${amount}%`;
}

playRefBtn?.addEventListener("click", () => {
  const selected = Number(aiSurahSelect?.value || surahs[0].number);
  const ayah = Number(aiAyahSelect?.value || 1);
  playReferenceFromSources(selected, ayah, 0);
});

recordToggle?.addEventListener("click", async () => {
  if (mediaRecorder && mediaRecorder.state === "recording") {
    mediaRecorder.stop();
    recordToggle.textContent = "ابدأ التسجيل";
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recordedChunks = [];
    mediaRecorder = new MediaRecorder(stream);
    recordingStart = Date.now();

    startLevelMonitor(stream);

    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) recordedChunks.push(event.data);
    };

    mediaRecorder.onstop = () => {
      if (recordedChunks.length) {
        const blob = new Blob(recordedChunks, { type: "audio/webm" });
        recordedUrl = URL.createObjectURL(blob);
        lastRecordingBlob = blob;
        const seconds = Math.max(1, Math.round((Date.now() - recordingStart) / 1000));
        recordLength.textContent = `تم التسجيل (${seconds} ث)`;
        aiStatus.textContent = "جاهز للتحليل. اضغط تحليل النطق.";
      }
      stopLevelMonitor();
      stream.getTracks().forEach((t) => t.stop());
    };

    mediaRecorder.start();
    recordToggle.textContent = "أوقف التسجيل";
    aiStatus.textContent = "جارٍ التسجيل...";
    recordLength.textContent = "يسجّل الآن";
  } catch (err) {
    aiStatus.textContent = "الميكروفون غير متاح. اسمح بالإذن أو جرّب متصفحاً آخر.";
  }
});

analyzeBtn?.addEventListener("click", () => {
  if (!recordedUrl || !lastRecordingBlob) {
    aiStatus.textContent = "سجّل أولاً قبل التحليل.";
    return;
  }
  const surah = Number(aiSurahSelect?.value || 1);
  const ayah = Number(aiAyahSelect?.value || 1);
  aiStatus.textContent = apiConfig.endpoint
    ? "يتم تحليل التسجيل عبر الـ API..."
    : "لم يتم ضبط الـ API، سيتم استخدام محاكاة محلية.";
  analyzeBtn.disabled = true;

  analyzeWithApi(surah, ayah, lastRecordingBlob)
    .then(({ score, wordStatuses, wordScores }) => {
      const safeScore = clampScore(score);
      aiMeterFill.style.width = `${safeScore}%`;
      aiScore.textContent = `درجة التطابق: ${safeScore}%`;
      applyWordAudit(safeScore, ayah, wordStatuses, wordScores);
      aiStatus.textContent = "تم التقييم عبر الـ API بنجاح.";
    })
    .catch((err) => {
      console.warn("API analysis failed, using mock", err);
      aiStatus.textContent = "تعذر الاتصال بالـ API، سيتم استخدام محاكاة محلية.";
      return simulateInference().then((score) => {
        const safeScore = clampScore(score);
        aiMeterFill.style.width = `${safeScore}%`;
        aiScore.textContent = `درجة التطابق: ${safeScore}%`;
        applyWordAudit(safeScore, ayah);
        aiStatus.textContent = "تم التقييم بالمحاكاة.";
      });
    })
    .finally(() => {
      analyzeBtn.disabled = false;
    });
});

function simulateInference() {
  return new Promise((resolve) => {
    setTimeout(() => {
      const score = Math.min(98, Math.max(35, Math.floor(Math.random() * 60) + 40));
      resolve(score);
    }, 900);
  });
}

function buildSurahOptions() {
  [surahSelect, aiSurahSelect].forEach((sel) => {
    if (!sel) return;
    sel.innerHTML = "";
    surahs.forEach((s) => {
      const option = document.createElement("option");
      option.value = s.number;
      option.textContent = `${s.number.toString().padStart(3, "0")} - ${s.nameAr} (${s.nameEn})`;
      sel.appendChild(option);
    });
  });

  surahSelect?.addEventListener("change", () => buildAyahOptions(surahSelect, ayahSelect));
  aiSurahSelect?.addEventListener("change", () => {
    buildAyahOptions(aiSurahSelect, aiAyahSelect);
    renderAyahWords(Number(aiAyahSelect?.value || 1));
  });
  aiAyahSelect?.addEventListener("change", () => renderAyahWords(Number(aiAyahSelect?.value || 1)));
}

playSurahBtn?.addEventListener("click", () => {
  const selected = Number(surahSelect?.value || surahs[0].number);
  const ayah = Number(ayahSelect?.value || 1);
  playSurahFromSources(selected, ayah, 0);
});

function playSurahFromSources(selectedSurah, selectedAyah, sourceIndex) {
  playAyahAudio(selectedSurah, selectedAyah, sourceIndex, surahStatus, "السورة", "الآية", playAudioEl);
}

function playReferenceFromSources(selectedSurah, selectedAyah, sourceIndex) {
  playAyahAudio(selectedSurah, selectedAyah, sourceIndex, aiStatus, "التلاوة المرجعية", "التلاوة المرجعية", refAudioEl);
}

// قياس حي لمستوى الصوت أثناء التسجيل لإظهار الحركة اللونية
function startLevelMonitor(stream) {
  try {
    if (!audioContext) {
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 1024;
    levelData = new Uint8Array(analyser.frequencyBinCount);
    const source = audioContext.createMediaStreamSource(stream);
    source.connect(analyser);

    const loop = () => {
      analyser.getByteTimeDomainData(levelData);
      let sum = 0;
      for (let i = 0; i < levelData.length; i += 1) {
        const v = (levelData[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / levelData.length);
      const level = Math.min(1, rms * 4); // تضخيم بسيط ليظهر التغيير بسرعة
      aiMeterFill.style.width = `${Math.max(4, Math.round(level * 100))}%`;
      aiMeterFill.style.background = level > 0.6 ? "linear-gradient(90deg, #f8b234, #f87171)" : "linear-gradient(90deg, #f8d477, #0f766e)";
      levelRaf = requestAnimationFrame(loop);
    };
    levelRaf = requestAnimationFrame(loop);
  } catch (err) {
    // إذا فشل التحليل الصوتي نتابع بدون المؤشر الحي
    console.warn("Audio level monitor disabled", err);
  }
}

function stopLevelMonitor() {
  if (levelRaf) cancelAnimationFrame(levelRaf);
  levelRaf = null;
  aiMeterFill.style.width = "0%";
  aiMeterFill.style.background = "linear-gradient(90deg, #f8d477, #0f766e)";
}

// تلوين الكلمات بعد التحليل (محاكاة محلية)
function applyWordAudit(score, ayahNumber, statusesFromApi = [], wordScoresFromApi = []) {
  const words = fatihaWords[ayahNumber] || [];
  let statuses = normalizeStatuses(statusesFromApi, words);
  let wordScores = normalizeWordScores(wordScoresFromApi, words);

  if (!statuses.length || !statuses.some(Boolean)) {
    // fallback تلوين تقديري بالاعتماد على الدرجة العامة
    statuses = words.map(() => "good");
    if (score < 80 && words.length) {
      const warnIdx = Math.max(0, Math.floor(Math.random() * Math.max(1, words.length - 1)));
      statuses[warnIdx] = "warn";
    }
    if (score < 65 && words.length > 2) {
      const badIdx = Math.min(words.length - 1, Math.floor(Math.random() * words.length));
      statuses[badIdx] = "bad";
    }
  }

  renderAyahWords(ayahNumber, statuses, wordScores);
}

function renderAyahWords(ayahNumber, statuses = [], wordScores = []) {
  if (!ayahWordsEl) return;
  const words = fatihaWords[ayahNumber] || [];
  ayahWordsEl.innerHTML = "";
  words.forEach((w, idx) => {
    const badge = document.createElement("span");
    badge.className = "word-badge";
    const state = statuses[idx];
    if (state) badge.classList.add(`state-${state}`);
    badge.textContent = w;

    const scoreVal = wordScores[idx];
    if (typeof scoreVal === "number" && !Number.isNaN(scoreVal)) {
      const pill = document.createElement("span");
      pill.className = "word-score-badge";
      pill.textContent = `${Math.round(scoreVal)}%`;
      badge.appendChild(pill);
    }

    ayahWordsEl.appendChild(badge);
  });
}

function normalizeStatuses(rawStatuses, words) {
  if (!rawStatuses || !Array.isArray(rawStatuses)) return [];
  const states = new Array(words.length).fill("");
  rawStatuses.forEach((item, idx) => {
    let targetIdx = idx;
    let state;
    if (typeof item === "string") {
      state = normalizeState(item);
    } else if (typeof item === "number") {
      state = scoreToState(item);
    } else if (item && typeof item === "object") {
      const { status, state: st, score, text } = item;
      state = normalizeState(status || st || (typeof score === "number" ? scoreToState(score) : ""));
      if (text) {
        const found = words.indexOf(text);
        if (found >= 0) targetIdx = found;
      }
    }
    if (!state) return;
    if (targetIdx >= 0 && targetIdx < states.length) {
      states[targetIdx] = state;
    }
  });
  return states;
}

function normalizeState(state) {
  if (!state) return "";
  const s = `${state}`.toLowerCase();
  if (s.includes("good") || s.includes("high") || s.includes("ok")) return "good";
  if (s.includes("warn") || s.includes("mid") || s.includes("medium") || s.includes("avg")) return "warn";
  if (s.includes("bad") || s.includes("low") || s.includes("poor") || s.includes("weak")) return "bad";
  return "";
}

function scoreToState(score) {
  if (typeof score !== "number" || Number.isNaN(score)) return "";
  if (score >= 85) return "good";
  if (score >= 65) return "warn";
  return "bad";
}

function normalizeWordScores(rawScores, words) {
  if (!rawScores || !Array.isArray(rawScores)) return [];
  const scores = new Array(words.length).fill(null);
  rawScores.forEach((item, idx) => {
    let targetIdx = idx;
    let val = null;
    if (typeof item === "number") {
      val = item;
    } else if (item && typeof item === "object") {
      const { score, value, word, text } = item;
      const num = Number(score ?? value);
      if (!Number.isNaN(num)) val = num;
      const label = word || text;
      if (label) {
        const found = words.indexOf(label);
        if (found >= 0) targetIdx = found;
      }
    }
    if (val === null || Number.isNaN(Number(val))) return;
    if (targetIdx >= 0 && targetIdx < scores.length) {
      scores[targetIdx] = Number(val);
    }
  });
  return scores;
}

function playAyahAudio(selectedSurah, selectedAyah, sourceIndex, statusEl, contextLabel, errorContext, audioEl) {
  const source = surahSources[sourceIndex];
  if (!source) {
    statusEl.textContent = `تعذر تشغيل ${errorContext || "الصوت"} من كل المصادر المتاحة (قد يكون حجب CORS).`;
    return;
  }

  const payload = buildSourcePayload(selectedSurah, selectedAyah);
  const url = source.build(payload);
  if (!url) {
    playAyahAudio(selectedSurah, selectedAyah, sourceIndex + 1, statusEl, contextLabel, errorContext, audioEl);
    return;
  }

  const surahName = surahs.find((s) => s.number === selectedSurah)?.nameAr || "";
  const label = source.label;
  const descriptor = contextLabel === "التلاوة المرجعية" ? `التلاوة المرجعية: ${surahName} - آية ${selectedAyah}` : `${surahName} - آية ${selectedAyah}`;

  audioEl.oncanplay = null;
  audioEl.onerror = null;
  audioEl.pause();
  audioEl.currentTime = 0;
  audioEl.src = url;
  statusEl.textContent = `يتم تحميل ${descriptor} (${label})...`;

  audioEl.onerror = () => {
    statusEl.textContent = `فشل المصدر (${label})، جارٍ تجربة مصدر آخر...`;
    playAyahAudio(selectedSurah, selectedAyah, sourceIndex + 1, statusEl, contextLabel, errorContext, audioEl);
  };

  const playPromise = audioEl.play();
  if (playPromise && typeof playPromise.then === "function") {
    playPromise
      .then(() => {
        statusEl.textContent = `يتم تشغيل ${descriptor} (${label}).`;
      })
      .catch(() => {
        statusEl.textContent = `تعذر التشغيل. الانتقال لمصدر آخر...`;
        playAyahAudio(selectedSurah, selectedAyah, sourceIndex + 1, statusEl, contextLabel, errorContext, audioEl);
      });
  } else {
    statusEl.textContent = `يتم تشغيل ${descriptor} (${label}).`;
  }
}

function buildAyahOptions(surahSel, ayahSel) {
  if (!surahSel || !ayahSel) return;
  const surahNumber = Number(surahSel.value || 1);
  const count = ayahCounts[surahNumber - 1] || 7;
  ayahSel.innerHTML = "";
  for (let i = 1; i <= count; i += 1) {
    const option = document.createElement("option");
    option.value = i;
    option.textContent = `آية ${i}`;
    ayahSel.appendChild(option);
  }
}

function getGlobalAyahIndex(surahNumber, ayahNumber) {
  const prefix = ayahCounts.slice(0, surahNumber - 1).reduce((acc, n) => acc + n, 0);
  return prefix + ayahNumber;
}

function buildSourcePayload(surahNumber, ayahNumber) {
  const globalAyah = getGlobalAyahIndex(surahNumber, ayahNumber);
  const paddedSurah = surahNumber.toString().padStart(3, "0");
  const paddedAyah = ayahNumber.toString().padStart(3, "0");
  return { surahNumber, ayahNumber, globalAyah, paddedSurah, paddedAyah };
}

async function analyzeWithApi(surah, ayah, blob) {
  if (!apiConfig.endpoint) {
    throw new Error("API endpoint not configured");
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), apiConfig.timeoutMs || 15000);

  const formData = new FormData();
  formData.append("audio", blob, "recording.webm");
  formData.append("surah", String(surah));
  formData.append("ayah", String(ayah));

  const headers = {};
  if (apiConfig.authToken) {
    headers.Authorization = `Bearer ${apiConfig.authToken}`;
  }

  const resp = await fetch(apiConfig.endpoint, {
    method: "POST",
    body: formData,
    headers,
    signal: controller.signal,
  });

  clearTimeout(timeoutId);

  if (!resp.ok) {
    throw new Error(`API HTTP ${resp.status}`);
  }

  const json = await resp.json();
  const score = Number(json?.score ?? json?.data?.score);
  const rawWords = json?.wordStatuses || json?.words || json?.data?.wordStatuses || json?.data?.words || [];
  const rawScores = json?.wordScores || json?.data?.wordScores || rawWords;
  const wordStatuses = normalizeStatuses(rawWords, fatihaWords[ayah] || []);
  const wordScores = normalizeWordScores(rawScores, fatihaWords[ayah] || []);

  if (Number.isNaN(score)) {
    throw new Error("API response missing numeric score");
  }

  return { score, wordStatuses, wordScores };
}

function clampScore(score) {
  if (typeof score !== "number" || Number.isNaN(score)) return 0;
  return Math.max(0, Math.min(100, Math.round(score)));
}
