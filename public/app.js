(() => {
  const views = {
    home: document.getElementById("view-home"),
    watch: document.getElementById("view-watch"),
    discuss: document.getElementById("view-discuss"),
  };

  const chaptersList = document.getElementById("chaptersList");
  const runtimeLabel = document.getElementById("runtimeLabel");
  const activeSceneBadge = document.getElementById("activeSceneBadge");
  const npAct = document.getElementById("npAct");
  const npTitle = document.getElementById("npTitle");
  const npSoundbite = document.getElementById("npSoundbite");
  const ytPlaceholder = document.getElementById("ytPlaceholder");

  const micBtn = document.getElementById("micBtn");
  const micLabel = document.getElementById("micLabel");
  const voiceStatus = document.getElementById("voiceStatus");
  const chatLog = document.getElementById("chatLog");
  const textForm = document.getElementById("textForm");
  const textInput = document.getElementById("textInput");
  const autoSpeakToggle = document.getElementById("autoSpeakToggle");
  const handsFreeToggle = document.getElementById("handsFreeToggle");
  const studioVoiceToggle = document.getElementById("studioVoiceToggle");
  const stopAudioBtn = document.getElementById("stopAudioBtn");
  const discussSceneBtn = document.getElementById("discussSceneBtn");

  const reflectionForm = document.getElementById("reflectionForm");
  const refName = document.getElementById("refName");
  const refRole = document.getElementById("refRole");
  const refMessage = document.getElementById("refMessage");
  const refStatus = document.getElementById("refStatus");
  const reflectionsList = document.getElementById("reflectionsList");
  const dictateRefBtn = document.getElementById("dictateRefBtn");

  const params = new URLSearchParams(window.location.search);
  const youtubeId = (params.get("v") || window.SITE_CONFIG?.youtubeVideoId || "").trim();

  const sessionId = `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  let chapters = [];
  let currentSceneNum = 1;
  let activePersona = "guide";
  let conversationHistory = [];
  let currentAudioEl = null;
  let isListening = false;
  let recognition = null;
  let ytPlayer = null;
  let ytTimer = null;

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  function initYouTubePlayer() {
    if (!youtubeId) {
      ytPlaceholder.hidden = false;
      return;
    }
    const tag = document.createElement("script");
    tag.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(tag);
    window.onYouTubeIframeAPIReady = () => {
      ytPlayer = new window.YT.Player("ytPlayer", {
        width: "100%",
        height: "100%",
        videoId: youtubeId,
        playerVars: { rel: 0, modestbranding: 1, cc_load_policy: 1 },
        events: {
          onStateChange: (ev) => {
            if (ev.data === window.YT.PlayerState.PLAYING && !ytTimer) {
              ytTimer = setInterval(() => {
                if (!ytPlayer || !chapters.length) return;
                const t = ytPlayer.getCurrentTime ? ytPlayer.getCurrentTime() : 0;
                for (let i = chapters.length - 1; i >= 0; i--) {
                  if (t >= chapters[i].start_sec - 0.1) {
                    if (chapters[i].scene_number !== currentSceneNum) {
                      updateActiveSceneUI(chapters[i].scene_number);
                    }
                    break;
                  }
                }
              }, 800);
            }
          },
        },
      });
    };
  }

  function showView(name) {
    const target = views[name] ? name : "home";
    Object.entries(views).forEach(([key, el]) => {
      el.hidden = key !== target;
    });
    if (target !== "watch" && ytPlayer && ytPlayer.pauseVideo) {
      ytPlayer.pauseVideo();
    }
    if (target !== "discuss") stopAllPlaybackAudio();
    window.scrollTo({ top: 0, behavior: "instant" });
    if (window.location.hash !== `#${target}`) {
      history.replaceState(null, "", `#${target}`);
    }
  }

  document.getElementById("goWatchBtn").addEventListener("click", () => showView("watch"));
  document.getElementById("goDiscussBtn").addEventListener("click", () => showView("discuss"));
  document.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => showView(btn.dataset.nav));
  });

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function stopAllPlaybackAudio() {
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    if (currentAudioEl) {
      currentAudioEl.pause();
      currentAudioEl = null;
    }
  }

  function appendMessage(role, label, text) {
    const el = document.createElement("div");
    el.className = `msg ${role === "user" ? "msg-user" : "msg-assistant"}`;
    el.innerHTML = `<div class="msg-meta">${escapeHtml(label)}</div><p>${escapeHtml(text)}</p>`;
    chatLog.appendChild(el);
    chatLog.scrollTop = chatLog.scrollHeight;
  }

  function updateActiveSceneUI(sceneNum) {
    const ch = chapters.find((c) => c.scene_number === sceneNum);
    if (!ch) return;
    currentSceneNum = sceneNum;
    activeSceneBadge.textContent = `Scene ${String(ch.scene_number).padStart(2, "0")} / ${chapters.length}`;
    npAct.textContent = ch.part;
    npTitle.textContent = `${String(ch.scene_number).padStart(2, "0")}. ${ch.title}`;
    npSoundbite.textContent = `“${ch.soundbite}”`;
    document.querySelectorAll(".chapter-item").forEach((node) => {
      node.classList.toggle("active", Number(node.dataset.scene) === sceneNum);
    });
  }

  async function loadChapters() {
    const resp = await fetch("/chapters.json");
    const data = await resp.json();
    chapters = data.chapters || [];
    runtimeLabel.textContent = formatTime(data.total_duration_sec || 0);
    chaptersList.innerHTML = "";

    chapters.forEach((ch) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chapter-item";
      btn.dataset.scene = String(ch.scene_number);
      btn.innerHTML = `
        <div class="chapter-top">
          <span>Scene ${String(ch.scene_number).padStart(2, "0")}</span>
          <span>${formatTime(ch.start_sec)}</span>
        </div>
        <div class="chapter-name">${escapeHtml(ch.title)}</div>
      `;
      btn.addEventListener("click", () => {
        if (ytPlayer && ytPlayer.seekTo) {
          ytPlayer.seekTo(ch.start_sec, true);
          ytPlayer.playVideo();
        }
        updateActiveSceneUI(ch.scene_number);
      });
      chaptersList.appendChild(btn);
    });

    if (chapters.length) updateActiveSceneUI(1);
  }

  document.querySelectorAll(".persona-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".persona-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activePersona = btn.dataset.persona;
      voiceStatus.textContent = `Now discussing with ${btn.querySelector("strong").textContent}.`;
    });
  });

  function speakBrowserVoice(text, onDone) {
    if (!window.speechSynthesis) return onDone && onDone();
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.02;
    utter.pitch = activePersona === "emma" ? 1.12 : activePersona === "david" ? 0.9 : 1.0;
    utter.onend = () => onDone && onDone();
    utter.onerror = () => onDone && onDone();
    window.speechSynthesis.speak(utter);
  }

  async function speakReply(text) {
    if (!autoSpeakToggle.checked) {
      if (handsFreeToggle.checked) startListening();
      return;
    }
    stopAllPlaybackAudio();
    const afterDone = () => {
      voiceStatus.textContent = handsFreeToggle.checked ? "Listening again..." : "Ready for your next thought.";
      if (handsFreeToggle.checked) setTimeout(() => startListening(), 350);
    };

    if (studioVoiceToggle.checked) {
      voiceStatus.textContent = "Generating studio voice reply...";
      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ persona: activePersona, text }),
        });
        if (!res.ok) throw new Error("Studio TTS unavailable");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        currentAudioEl = audio;
        voiceStatus.textContent = "Speaking (Gemini Studio Voice)...";
        audio.onended = () => {
          URL.revokeObjectURL(url);
          currentAudioEl = null;
          afterDone();
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          currentAudioEl = null;
          speakBrowserVoice(text, afterDone);
        };
        await audio.play();
        return;
      } catch {
        voiceStatus.textContent = "Using instant browser voice...";
      }
    }

    voiceStatus.textContent = "Speaking...";
    speakBrowserVoice(text, afterDone);
  }

  async function sendDiscussionMessage(userText, inputMode = "text") {
    const cleaned = userText.trim();
    if (!cleaned) return;

    stopAllPlaybackAudio();
    appendMessage("user", "You", cleaned);
    conversationHistory.push({ role: "user", text: cleaned });
    voiceStatus.textContent = "Thinking...";

    try {
      const resp = await fetch("/api/discuss", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          persona: activePersona,
          message: cleaned,
          history: conversationHistory.slice(-10),
          current_scene: currentSceneNum,
          session_id: sessionId,
          input_mode: inputMode,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || data.error) throw new Error(data.error || "Discussion error");
      appendMessage("assistant", data.persona || "Guide", data.reply);
      conversationHistory.push({ role: "assistant", text: data.reply });
      await speakReply(data.reply);
    } catch (err) {
      voiceStatus.textContent = `Could not reach discussion engine: ${err.message}`;
    }
  }

  function startListening() {
    if (!SpeechRecognition) {
      voiceStatus.textContent = "Voice input works in Chrome or Edge — you can type below anytime.";
      return;
    }
    if (isListening) return recognition.stop();

    stopAllPlaybackAudio();
    recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.interimResults = true;
    recognition.continuous = false;

    let finalTranscript = "";
    recognition.onstart = () => {
      isListening = true;
      micBtn.classList.add("listening");
      micLabel.textContent = "Listening... (Tap to Stop)";
      voiceStatus.textContent = "Listening — speak naturally...";
    };
    recognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalTranscript += piece + " ";
        else interim += piece;
      }
      voiceStatus.textContent = (finalTranscript + interim).trim() || "Listening...";
    };
    recognition.onerror = (e) => {
      isListening = false;
      micBtn.classList.remove("listening");
      micLabel.textContent = "Tap to Speak";
      voiceStatus.textContent = `Microphone note: ${e.error}. Try again or type below.`;
    };
    recognition.onend = () => {
      isListening = false;
      micBtn.classList.remove("listening");
      micLabel.textContent = "Tap to Speak";
      if (finalTranscript.trim()) sendDiscussionMessage(finalTranscript.trim(), "voice");
      else voiceStatus.textContent = "Ready — tap the microphone whenever you want to speak.";
    };
    recognition.start();
  }

  micBtn.addEventListener("click", startListening);
  stopAudioBtn.addEventListener("click", () => {
    stopAllPlaybackAudio();
    voiceStatus.textContent = "Stopped audio.";
  });

  textForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = textInput.value.trim();
    if (!val) return;
    textInput.value = "";
    sendDiscussionMessage(val, "text");
  });

  document.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => sendDiscussionMessage(chip.textContent, "prompt"));
  });

  discussSceneBtn.addEventListener("click", () => {
    const ch = chapters.find((c) => c.scene_number === currentSceneNum);
    const prompt = ch
      ? `Let's talk about Scene ${ch.scene_number}: "${ch.title}". What is the most important takeaway here?`
      : "Let's discuss what I just watched.";
    showView("discuss");
    sendDiscussionMessage(prompt, "scene_button");
  });

  async function loadReflections() {
    const resp = await fetch("/api/reflections");
    const data = await resp.json();
    const items = data.reflections || [];
    reflectionsList.innerHTML = "";
    items.forEach((item) => {
      const card = document.createElement("article");
      card.className = "ref-card";
      const dateStr = item.created_at ? new Date(item.created_at).toLocaleDateString() : "";
      card.innerHTML = `
        <div class="ref-card-head">
          <strong>${escapeHtml(item.name)} • ${escapeHtml(item.role || "Viewer")}</strong>
          <span>${escapeHtml(dateStr)}</span>
        </div>
        <p>${escapeHtml(item.message)}</p>
      `;
      reflectionsList.appendChild(card);
    });
  }

  reflectionForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const message = refMessage.value.trim();
    if (!message) return;
    refStatus.textContent = "Saving...";
    const resp = await fetch("/api/reflections", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: refName.value.trim() || "Visitor",
        role: refRole.value,
        message,
      }),
    });
    if (resp.ok) {
      refMessage.value = "";
      refStatus.textContent = "Saved to reflections spreadsheet!";
      await loadReflections();
    } else {
      refStatus.textContent = "Could not save reflection.";
    }
  });

  dictateRefBtn.addEventListener("click", () => {
    if (!SpeechRecognition) {
      refStatus.textContent = "Voice dictation works in Chrome or Edge.";
      return;
    }
    const rec = new SpeechRecognition();
    rec.lang = "en-US";
    refStatus.textContent = "Listening...";
    rec.onresult = (ev) => {
      const spoken = ev.results[0][0].transcript;
      refMessage.value = (refMessage.value ? refMessage.value + " " : "") + spoken;
      refStatus.textContent = "Dictation added — click Post Reflection to save.";
    };
    rec.onerror = () => {
      refStatus.textContent = "Could not capture dictation — please try again.";
    };
    rec.start();
  });

  const initialHash = (window.location.hash || "").replace("#", "");
  showView(views[initialHash] ? initialHash : "home");
  initYouTubePlayer();
  loadChapters();
  loadReflections();
})();
