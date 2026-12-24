(() => {
  'use strict';
  const el = id => document.getElementById(id);
  const frameIds = {
    agent: '6_83', cards: '3_229', notes: '3_2', planet: '3_157', camera: '14_175', photo: '18_190',
    record: '37_39', review: '43_190', create: '18_224', help: '32_31', friend: '43_315',
  };
  const settings = window.aiMeSettings;
  const viewport = el('app-viewport');
  const artboard = el('0_1');
  const dialog = el('app-dialog');
  const state = { notes: [], planetPins: {}, profiles: { me: {name:'ME'}, agent: {name:'AI ME'} } };
  const requests = new Map();
  let requestId = 0;
  let writeQueue = Promise.resolve();
  let route = '';
  let screen = null;
  let transition = [];
  let notePlanet;
  let noticeTimer;
  let stream;
  let cameraToken = 0;
  let inlineStream;
  let inlineCameraToken = 0;
  let inlineCameraActive = false;
  let facingMode = 'environment';
  let photoCards = [];
  let photoIndex = 0;
  let photoSpeechCard = null;
  let photoSpeechSession = 0;
  let recordingText = '';
  let eventDrafts = [];
  let reviewDeleting = false;
  let deletedEvents = new Set();
  let pendingMic = false;
  let recordingVersion = 0;
  let speechVersion = 0;
  let speechPhase = '';
  let recordIntroTimer;
  let recordPromptReady = false;
  let recordAnalyzing = false;
  let normalViewport = {width:0, height:0};
  let keyboardOpen = false;
  let reviewSaving = false;
  let photoSaving = false;
  let context = [];
  let creationKey = '';
  let creationResult;
  let friend = null;
  let chat = [];
  let chatSession = 0;
  let chatPending = false;
  let homeMenu = null;

  const moods = {
    joy: ['开心', '#624a19', '#fff0ba', 'MoodJoy1.svg'],
    embarrassment: ['尴尬', '#753958', '#ffe1ed', 'MoodEmbarrassment1.svg'],
    fear: ['害怕', '#3e416d', '#e5e6fe', 'MoodFear2.svg'],
    anxiety: ['焦虑', '#684329', '#fce5d6', 'MoodAnxiety1.svg'],
    disgust: ['反感', '#435c33', '#e1f4da', 'MoodDisgust1.svg'],
    calm: ['平静', '#365064', '#e1f2fa', 'OrbSpark.svg'],
  };
  const DEFAULT_ME_AVATAR = 'image/5422fa0ad9ebe1ceb5fce907b42048896c6b85fe.jpg';
  const DEFAULT_AGENT_AVATAR = 'image/a6d979449f853108e9c3bb39a706fdf88907b4b0.jpg';
  const friends = [
    ['32_143','paul-graham','Paul Graham','image/people/person_image_1.png'],
    ['32_157','karpathy','Karpathy','image/people/person_image_2%20.png'],
    ['32_169','zhang-yiming','张一鸣','image/people/person_image_3.png'],
    ['32_182','ilya-sutskever','Ilya Sutskever','image/people/person_image_4.png'],
    ['32_195','mrbeast','MrBeast','image/people/person_image_5.png'],
    ['32_208','trump','特朗普','image/people/person_image_6%20.png'],
    ['32_220','steve-jobs','乔布斯','image/people/person_image_7.png'],
    ['32_234','elon-musk','马斯克','image/people/person_image_8.png'],
    ['32_247','munger','查理·芒格','image/people/person_image_9.png'],
    ['32_261','feynman','理查德·费曼','image/people/person_image_10.png'],
    ['32_274','zhangxuefeng','张雪峰','image/people/person_image_11.png'],
    ['32_288','sun-yuchen','孙宇晨','image/people/person_image_12.png'],
  ];
  const avatarForRole = role => role === 'me'
    ? (state.profiles.me.avatar || DEFAULT_ME_AVATAR)
    : (state.profiles.agent.avatar || DEFAULT_AGENT_AVATAR);
  const safeText = value => typeof value === 'string' ? value.trim() : '';
  const today = () => {
    const date = new Date();
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map(number => String(number).padStart(2, '0')).join('-');
  };
  const uid = () => globalThis.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random().toString(36).slice(2);
  const make = (tag, className, label) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (label != null) node.textContent = label;
    return node;
  };
  function mood(name) {
    const normalized = safeText(name).toLowerCase();
    const key = Object.keys(moods).find(item => item === normalized || moods[item][0] === normalized) ?? 'calm';
    const [label, color, bg, icon] = moods[key];
    return {key, label, color, bg, icon: 'image/' + icon};
  }
  function notice(message) {
    const status = el('app-notice');
    status.textContent = message;
    status.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { status.hidden = true; }, 4200);
  }
  function report(error) { notice(error?.message || '这个操作没有完成。'); }
  function act(id, label, operation) {
    const node = typeof id === 'string' ? el(id) : id;
    if (!node) return;
    node.dataset.appAction = '';
    if (!['BUTTON', 'A', 'INPUT'].includes(node.tagName)) {
      node.setAttribute('role', 'button');
      node.tabIndex = 0;
      node.onkeydown = event => {
        if (event.target === node && ['Enter', ' '].includes(event.key)) {
          event.preventDefault();
          node.click();
        }
      };
    }
    node.setAttribute('aria-label', label);
    node.onclick = event => {
      event.stopPropagation();
      if (node.getAttribute('aria-disabled') === 'true' || node.disabled) return;
      Promise.resolve().then(() => operation(event, node)).catch(report);
    };
  }
  function native(action, payload = {}) {
    if (!window.AndroidApp?.request) return Promise.reject(new Error('请在 Android 应用中使用此功能。'));
    const id = String(++requestId);
    const timeout = {configureAi:900000, pick:300000, speech:190000}[action] ?? 65000;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        requests.delete(id);
        reject(new Error('操作超时，请重试。'));
      }, timeout);
      requests.set(id, {resolve, reject, timer});
      try { window.AndroidApp.request(id, action, JSON.stringify(payload)); }
      catch (error) { clearTimeout(timer); requests.delete(id); reject(error); }
    });
  }
  window.aiMeNativeResult = (id, result) => {
    const request = requests.get(String(id));
    if (!request) return;
    requests.delete(String(id));
    clearTimeout(request.timer);
    if (result?.ok) request.resolve(result.value);
    else request.reject(new Error(result?.error || 'Android 操作失败。'));
  };
  function persist() {
    const snapshot = JSON.parse(JSON.stringify(state));
    const write = writeQueue.then(() => native('save', snapshot));
    writeQueue = write.catch(() => {});
    return write;
  }
  async function appendNotes(notes) {
    const knownIds = new Set(state.notes.map(note => note.id));
    const fresh = notes.filter(note => !knownIds.has(note.id));
    state.notes.push(...fresh);
    try { await persist(); }
    catch (error) {
      const failed = new Set(fresh.map(note => note.id));
      state.notes = state.notes.filter(note => !failed.has(note.id));
      throw error;
    }
  }
  function newNote({
    id = uid(), title, text = '', kind, tags = [], images = [],
    userText = '', description = '', evaluation = '', suggestions = [], moodTags = [], moodReason = '',
  }) {
    const note = {id, date: today(), title, text, kind, moods: tags, images, files: []};
    if (safeText(userText)) note.userText = safeText(userText);
    if (safeText(description)) note.description = safeText(description);
    if (safeText(evaluation)) note.evaluation = safeText(evaluation);
    if (Array.isArray(suggestions) && suggestions.length) note.suggestions = suggestions.map(safeText).filter(Boolean).slice(0, 5);
    if (Array.isArray(moodTags) && moodTags.length) note.moodTags = moodTags.map(item => safeText(item).replace(/^#+/, '')).filter(Boolean).slice(0, 3);
    if (safeText(moodReason)) note.moodReason = safeText(moodReason);
    return note;
  }
  function homeFrame() {
    if (settings.home === 'goodMorning') return el('6_83');
    if (settings.home === 'cards') return el('3_229');
    if (settings.home === 'both') return el(state.notes.length ? '3_229' : '6_83');
    return el('app-start-gate');
  }
  const TOP_TRIM = 36;
  function fit() {
    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    if (!width || !height) return;
    const visual = window.visualViewport;
    const unzoomed = !visual || Math.abs(visual.scale - 1) < .05;
    const visibleTop = unzoomed ? visual?.offsetTop || 0 : 0;
    const visibleHeight = unzoomed ? Math.min(height, visual?.height || height) : height;
    const active = document.activeElement;
    const editing = active?.matches('textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="button"]), [contenteditable="true"]');
    const sameOrientation = Math.abs(width - normalViewport.width) < 8;
    const heightLoss = normalViewport.height - visibleHeight;
    keyboardOpen = unzoomed && sameOrientation && (keyboardOpen ? heightLoss > 24 : editing && heightLoss > 90);
    if (!keyboardOpen) normalViewport = {width, height};
    const layoutHeight = keyboardOpen ? normalViewport.height : height;
    const activeDesignHeight = 915 - TOP_TRIM;
    const scale = Math.min(width / 412, layoutHeight / activeDesignHeight);
    if (!scale) return;
    const top = (layoutHeight - activeDesignHeight * scale) / 2 - TOP_TRIM * scale;
    artboard.style.left = (width - 412 * scale) / 2 + 'px';
    artboard.style.top = top + 'px';
    artboard.style.transform = 'scale(' + scale + ')';
    const visibleBottom = Math.min(height, visibleTop + visibleHeight);
    const masked = keyboardOpen ? Math.max(0, (top + 915 * scale - visibleBottom) / scale) : 0;
    viewport.style.setProperty('--app-keyboard-inset', `${masked}px`);
    viewport.classList.toggle('app-keyboard-open', keyboardOpen);
    document.documentElement.style.setProperty('--app-visible-height', `${visibleHeight}px`);
    document.documentElement.style.setProperty('--app-visible-top', `${visibleTop}px`);
    if (keyboardOpen) keepEditorFieldVisible(active);
  }
  function keepEditorFieldVisible(input) {
    const editor = input?.closest('.np-note-editor, #app-dialog, .app-photo-scroll');
    if (!editor) return;
    const field = input.getBoundingClientRect();
    const panel = editor.getBoundingClientRect();
    if (field.bottom > panel.bottom - 12) editor.scrollTop += field.bottom - panel.bottom + 12;
  }
  function stopCamera() {
    cameraToken++;
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    if (video) video.srcObject = null;
  }
  function stopInlineCamera() {
    inlineCameraToken++;
    inlineCameraActive = false;
    inlineStream?.getTracks().forEach(track => track.stop());
    inlineStream = null;
    if (inlineVideo) inlineVideo.srcObject = null;
  }
  function stopMic() {
    if (!pendingMic) return;
    speechVersion++;
    pendingMic = false;
    speechPhase = '';
    photoSpeechCard = null;
    native('cancelSpeech').catch(() => {});
  }
  function go(destination, direction = 'forward') {
    const target = destination === 'home' ? homeFrame() : el(frameIds[destination]);
    if (!target) return;
    if (destination !== route) {
      if (route === 'camera') stopCamera();
      if (route === 'photo') stopInlineCamera();
      if (route === 'record') clearTimeout(recordIntroTimer);
      if (route === 'record' || route === 'review' || route === 'friend' || route === 'photo') stopMic();
      if (homeMenu) homeMenu.hidden = true;
    }
    if ((destination === 'create' || destination === 'help') && route === 'planet') {
      context = notePlanet?.selectedNotes().slice() ?? [];
    }
    const previous = screen;
    route = destination;
    screen = target;
    for (const animation of transition) animation.cancel();
    transition = [];
    for (const node of artboard.children) {
      node.hidden = node !== target && node !== previous;
      node.inert = node !== target;
    }
    target.hidden = false;
    target.inert = false;
    render();
    const noMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!previous || previous === target || direction === 'instant' || noMotion || !target.animate) {
      if (previous && previous !== target) previous.hidden = true;
      return;
    }
    const sign = direction === 'back' ? -1 : 1;
    const easing = getComputedStyle(document.documentElement).getPropertyValue('--slide-ease').trim();
    const options = {duration: 245, easing, fill: 'both'};
    target.style.zIndex = '2';
    previous.style.zIndex = '1';
    transition = [
      target.animate([{transform:'translateX(' + sign * 100 + '%)'}, {transform:'translateX(0)'}], options),
      previous.animate([{transform:'translateX(0)'}, {transform:'translateX(' + sign * -30 + '%)'}], options),
    ];
    Promise.allSettled(transition.map(animation => animation.finished)).then(results => {
      if (results.some(result => result.status === 'rejected')) return;
      if (screen !== previous) previous.hidden = true;
      if (screen === target) {
        transition.forEach(animation => animation.cancel());
        transition = [];
      }
    });
  }
  function dismissDialog() {
    if (dialog.open) dialog.close();
  }
  window.aiMeBack = () => {
    if (dialog.open) return dismissDialog();
    if (route === 'home' && screen === el('3_229')) return go('agent', 'back');
    const back = { cards:'agent', photo:'home', record:'home', review:'home', camera:'home',
      notes:'home', planet:'home', create:'planet', help:'create', friend:'help' };
    if (back[route]) go(back[route], 'back');
  };
  function hide(...ids) {
    ids.forEach(id => { if (el(id)) el(id).hidden = true; });
  }
  function dialogForm(title, contents, save, photoEditor = false) {
    dismissDialog();
    dialog.classList.toggle('app-photo-editor', photoEditor);
    dialog.replaceChildren();
    const form = make('form', 'app-dialog-content');
    const heading = make('h2', '', title);
    heading.id = 'app-dialog-heading';
    dialog.setAttribute('aria-labelledby', heading.id);
    const controls = make('div', 'app-actions');
    const confirm = make('button', '', '保存');
    const cancel = make('button', '', '取消');
    cancel.type = 'button';
    cancel.onclick = dismissDialog;
    controls.append(confirm, cancel);
    form.append(heading, ...contents, controls);
    form.onsubmit = async event => {
      event.preventDefault();
      confirm.disabled = true;
      try { await save(); dismissDialog(); }
      catch (error) { report(error); }
      finally { confirm.disabled = false; }
    };
    dialog.append(form);
    dialog.showModal();
  }
  function editProfile(role) {
    const original = state.profiles[role];
    const name = make('input');
    name.value = original.name;
    name.maxLength = 24;
    name.required = true;
    const label = make('label', '', '名称');
    label.append(name);
    const avatar = make('img');
    avatar.alt = '头像预览';
    avatar.hidden = !original.avatar;
    if (original.avatar) avatar.src = original.avatar;
    const pick = make('button', '', '更换头像');
    pick.type = 'button';
    let url = original.avatar;
    act(pick, '更换头像', async () => {
      const [file] = await native('pick', {kind:'image',multiple:false,limit:1});
      if (file) { url = file.url; avatar.src = url; avatar.hidden = false; }
    });
    dialogForm(role === 'me' ? '编辑 ME 资料' : '编辑 AI ME 资料', [label, avatar, pick], async () => {
      if (!name.value.trim()) throw new Error('请输入名称。');
      state.profiles[role] = {name:name.value.trim(), avatar:url};
      try { await persist(); }
      catch (error) { state.profiles[role] = original; throw error; }
      render();
    });
  }
  function profiles() {
    const bindings = [
      ['me','43_357','43_369'],
    ];
    for (const [role, labelId, avatarId] of bindings) {
      const model = state.profiles[role];
      const label = el(labelId);
      const avatar = el(avatarId);
      label.textContent = model.name;
      avatar.classList.add('app-avatar');
      avatar.toggleAttribute('data-profile-avatar', Boolean(model.avatar));
      if (model.avatar) avatar.style.setProperty('--profile-avatar', 'url("' + model.avatar + '")');
      else avatar.style.removeProperty('--profile-avatar');
      act(label, '编辑 ' + model.name + ' 的名称', () => editProfile(role));
      act(avatar, '编辑 ' + model.name + ' 的头像', () => editProfile(role));
    }
  }
  window.aiMeAndroidBack = () => {
    if (!dialog.open && (!route || route === 'agent' || (route === 'home' && screen === el('6_83')))) return false;
    window.aiMeBack();
    return true;
  };
  const video = make('video', 'app-photo-live');
  video.autoplay = true;
  video.playsInline = true;
  video.muted = true;
  video.setAttribute('aria-label', '相机取景');
  const cameraFallback = make('div', 'app-camera-fallback app-ui');
  cameraFallback.hidden = true;
  const cameraFallbackText = make('p', '', '相机暂不可用，可直接从图库上传照片。');
  const cameraFallbackActions = make('div', 'app-camera-fallback-actions');
  const cameraRetryBtn = make('button', '', '重试相机');
  cameraRetryBtn.type = 'button';
  const cameraPickBtn = make('button', 'app-btn-primary', '从图库上传');
  cameraPickBtn.type = 'button';
  cameraFallbackActions.append(cameraRetryBtn, cameraPickBtn);
  cameraFallback.append(cameraFallbackText, cameraFallbackActions);
  el('14_229').append(video, cameraFallback);
  const cameraAgentBtn = make('button', 'app-camera-agent-btn app-ui', '✨ 图文 Agent');
  cameraAgentBtn.type = 'button';
  el('14_175').append(cameraAgentBtn);
  const cameraGalleryCaption = make('span', 'app-camera-label app-camera-label-gallery', '图库');
  const cameraFlipCaption = make('span', 'app-camera-label app-camera-label-flip', '翻转');
  el('14_275').append(cameraGalleryCaption, cameraFlipCaption);
  el('14_288').textContent = '拍照或上传图片 · 语音补充分析心情';
  async function startCamera() {
    stopCamera();
    stopInlineCamera();
    cameraFallback.hidden = true;
    const token = cameraToken;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error();
      const next = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:facingMode}}, audio:false});
      if (token !== cameraToken || route !== 'camera') {
        next.getTracks().forEach(track => track.stop());
        return;
      }
      stream = next;
      video.srcObject = stream;
      await video.play();
    } catch {
      if (token === cameraToken && route === 'camera') {
        cameraFallback.hidden = false;
        notice('相机暂不可用，可从图库选择图片。');
      }
    }
  }
  function createPhotoCard(file = null, userText = '') {
    return {
      id: uid(),
      title: '',
      text: '',
      description: '',
      userText: safeText(userText),
      evaluation: '',
      suggestions: [],
      moods: [],
      moodTags: [],
      moodReason: '',
      file,
      analysisStatus: file ? 'pending' : 'idle',
      analysisError: '',
      needsKey: false,
      analysisVersion: 0,
    };
  }
  function formatPhotoNoteText(card) {
    const parts = [];
    if (safeText(card.userText)) parts.push('【我的记录】\n' + safeText(card.userText));
    if (safeText(card.description) && safeText(card.description) !== safeText(card.evaluation)) {
      parts.push('【画面简述】\n' + safeText(card.description));
    }
    if (safeText(card.evaluation)) parts.push('【Agent 评价】\n' + safeText(card.evaluation));
    if (Array.isArray(card.suggestions) && card.suggestions.length) {
      parts.push('【Agent 建议】\n' + card.suggestions.map(item => '• ' + item).join('\n'));
    }
    return parts.join('\n\n') || safeText(card.text);
  }
  function openCamera(reset = true) {
    if (reset) { photoCards = []; photoIndex = 0; }
    updateCameraStack();
    go('camera');
    void startCamera();
  }
  function openPhotoAgent(file = null) {
    stopCamera();
    if (file?.url) {
      const current = photoCards[photoIndex];
      if (current && !current.file) {
        current.file = file;
        go('photo');
        void analyzePhoto(current);
        return;
      }
      const card = createPhotoCard(file);
      photoCards.push(card);
      photoIndex = photoCards.length - 1;
      go('photo');
      void analyzePhoto(card);
      return;
    }
    if (!photoCards.length) {
      photoCards.push(createPhotoCard(null));
      photoIndex = 0;
    }
    go('photo');
  }
  function openPhoto(file) {
    if (!file?.url) return;
    openPhotoAgent(file);
  }
  async function photoDataUrl(url) {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('无法读取照片，可手动编辑。'));
      image.src = url;
    });
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    const scale = Math.min(1, 1024 / Math.max(width, height));
    const canvas = make('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const graphics = canvas.getContext('2d');
    if (!graphics) throw new Error('无法准备照片，可手动编辑。');
    graphics.fillStyle = '#ffffff';
    graphics.fillRect(0, 0, canvas.width, canvas.height);
    graphics.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', .82);
  }
  async function analyzePhotoData(imageUrl, userText = '') {
    if (!await native('aiStatus')) {
      const error = new Error('配置 DeepSeek API Key 后可自动分析照片与心情，也可手动编辑。');
      error.needsKey = true;
      throw error;
    }
    const dataUrl = await photoDataUrl(imageUrl);
    const result = await native('aiPhotoAgent', {dataUrl, userText: safeText(userText)});
    const evaluation = safeText(result?.evaluation || result?.text);
    const suggestions = Array.isArray(result?.suggestions) ? result.suggestions.map(safeText).filter(Boolean).slice(0, 5) : [];
    if (!safeText(result?.title) && !evaluation && !suggestions.length) {
      throw new Error('未收到图文分析结果，可重试或手动编辑。');
    }
    const rawMoods = Array.isArray(result?.moods) ? result.moods : [];
    const normalizedMoods = [...new Set(rawMoods.map(item => mood(item).key))].slice(0, 3);
    if (!normalizedMoods.length) normalizedMoods.push('calm');
    const rawTags = Array.isArray(result?.moodTags) ? result.moodTags : [];
    const normalizedTags = [...new Set(rawTags.map(item => safeText(item).replace(/^#+/, '')).filter(Boolean))].slice(0, 3);
    if (!normalizedTags.length) normalizedTags.push(...normalizedMoods.map(key => mood(key).label));
    return {
      title: safeText(result?.title) || '照片心情记录',
      description: safeText(result?.description),
      evaluation,
      suggestions,
      moods: normalizedMoods,
      moodTags: normalizedTags,
      moodReason: safeText(result?.moodReason),
      text: safeText(result?.text),
    };
  }
  async function analyzePhoto(card) {
    if (!card?.file?.url) {
      notice('请先拍照或从图库上传一张照片。');
      return;
    }
    const version = ++card.analysisVersion;
    card.analysisStatus = 'pending';
    card.analysisError = '';
    card.needsKey = false;
    if (route === 'photo') renderPhoto();
    try {
      const result = await analyzePhotoData(card.file.url, card.userText);
      if (!photoCards.includes(card) || card.analysisVersion !== version) return;
      card.title = result.title;
      card.description = result.description;
      card.evaluation = result.evaluation;
      card.suggestions = result.suggestions;
      card.moods = result.moods;
      card.moodTags = result.moodTags;
      card.moodReason = result.moodReason;
      card.text = formatPhotoNoteText(card);
      card.analysisStatus = 'ready';
    } catch (error) {
      if (!photoCards.includes(card) || card.analysisVersion !== version) return;
      card.analysisStatus = 'error';
      const msg = error?.message || '图文分析未完成，可重试或手动编辑。';
      card.needsKey = Boolean(error?.needsKey) || msg.includes('API Key') || msg.includes('密钥');
      card.analysisError = msg;
    } finally {
      if (route === 'photo' && photoCards.includes(card) && card.analysisVersion === version) renderPhoto();
    }
  }
  act(cameraRetryBtn, '重试打开相机', () => startCamera());
  act(cameraPickBtn, '从图库上传照片', async () => {
    const [file] = await native('pick', {kind:'image',multiple:false,limit:1});
    if (route === 'camera' && file) openPhoto(file);
  });
  act(cameraAgentBtn, '进入图文心情 Agent', () => openPhotoAgent());
  act('14_295','返回 00-The agent', () => go('home','back'));
  act('14_278','相册', async () => {
    const [file] = await native('pick', {kind:'image',multiple:false,limit:1});
    if (route === 'camera' && file) openPhoto(file);
  });
  act('14_285','切换相机', () => {
    facingMode = facingMode === 'environment' ? 'user' : 'environment';
    return startCamera();
  });
  let capturePending = false;
  async function captureVideoFrame(sourceVideo) {
    if (!sourceVideo?.videoWidth || !sourceVideo?.videoHeight) throw new Error('相机画面准备中。');
    const canvas = make('canvas');
    const scale = Math.min(1, 1440 / Math.max(sourceVideo.videoWidth, sourceVideo.videoHeight));
    canvas.width = Math.round(sourceVideo.videoWidth * scale);
    canvas.height = Math.round(sourceVideo.videoHeight * scale);
    const graphics = canvas.getContext('2d');
    graphics.drawImage(sourceVideo, 0, 0, canvas.width, canvas.height);
    return native('savePhoto', {dataUrl:canvas.toDataURL('image/jpeg',.84)});
  }
  act('14_282','拍照', async () => {
    if (capturePending) return;
    capturePending = true;
    try {
      const file = await captureVideoFrame(video);
      if (route === 'camera') openPhoto(file);
    } finally { capturePending = false; }
  });
  hide('23_38','23_49','23_50','37_367');
  el('43_54').textContent = 'AI Agent';
  el('43_55').textContent = '拍照/上传 + 语音，分析评价、建议与心情';
  const photoCardShell = el('23_33');
  const photoCard = el('23_34');
  const photoCardSurface = photoCard.querySelector('.Pixso-rectangle-23_35');
  const photoMoodHeader = make('div', 'app-photo-mood-header app-ui');
  const photoMoodIcon = make('img', 'app-photo-mood-icon');
  photoMoodIcon.alt = '';
  const photoMoodLabel = make('span', 'app-photo-mood-label', '');
  photoMoodHeader.append(photoMoodIcon, photoMoodLabel);
  photoMoodHeader.hidden = true;

  const photoScroll = make('div', 'app-photo-scroll app-ui');
  const photoSlot = make('div', 'app-photo-slot');
  const photoImage = make('img', 'app-photo-image');
  photoImage.alt = '待分析的照片';
  const photoEmpty = make('div', 'app-photo-empty');
  const photoEmptyHint = make('p', '', '上传照片或直接当页拍照');
  const photoEmptyButtons = make('div', 'app-photo-empty-actions');
  const photoStartCamBtn = make('button', 'app-btn-primary', '📷 当页拍照');
  photoStartCamBtn.type = 'button';
  const photoStartGalleryBtn = make('button', '', '🖼 图库上传');
  photoStartGalleryBtn.type = 'button';
  photoEmptyButtons.append(photoStartCamBtn, photoStartGalleryBtn);
  photoEmpty.append(photoEmptyHint, photoEmptyButtons);

  const photoQuickActions = make('div', 'app-photo-quick-actions');
  const photoRetakeBtn = make('button', '', '📷 当页拍照');
  photoRetakeBtn.type = 'button';
  const photoReplaceBtn = make('button', '', '🖼 换图');
  photoReplaceBtn.type = 'button';
  photoQuickActions.append(photoRetakeBtn, photoReplaceBtn);

  const inlineCameraPane = make('div', 'app-inline-camera');
  inlineCameraPane.hidden = true;
  const inlineVideo = make('video', 'app-photo-inline-video');
  inlineVideo.autoplay = true;
  inlineVideo.playsInline = true;
  inlineVideo.muted = true;
  inlineVideo.setAttribute('aria-label', '当页实时取景');
  const inlineCameraBar = make('div', 'app-inline-camera-bar');
  const inlineCancelBtn = make('button', '', '取消');
  inlineCancelBtn.type = 'button';
  const inlineCaptureBtn = make('button', 'app-inline-shutter', '拍照');
  inlineCaptureBtn.type = 'button';
  const inlineFlipBtn = make('button', '', '翻转');
  inlineFlipBtn.type = 'button';
  inlineCameraBar.append(inlineCancelBtn, inlineCaptureBtn, inlineFlipBtn);
  inlineCameraPane.append(inlineVideo, inlineCameraBar);
  photoSlot.append(photoImage, photoEmpty, photoQuickActions, inlineCameraPane);

  const photoVoiceBox = make('section', 'app-photo-voice-box');
  const photoVoiceTop = make('div', 'app-photo-voice-top');
  const photoVoiceTitle = make('span', 'app-photo-voice-title', '语音 / 文字补充');
  const photoSpeechStatus = make('span', 'app-photo-speech-status', '');
  photoSpeechStatus.setAttribute('role', 'status');
  photoVoiceTop.append(photoVoiceTitle, photoSpeechStatus);
  const photoVoiceInput = make('textarea', 'app-photo-voice-input');
  photoVoiceInput.rows = 2;
  photoVoiceInput.maxLength = 4000;
  photoVoiceInput.placeholder = '点击语音输入说说这张照片的想法或故事，也可直接打字…';
  photoVoiceInput.setAttribute('aria-label', '照片相关语音或文字说明');
  photoVoiceInput.addEventListener('input', () => {
    const draft = photoCards[photoIndex];
    if (draft) draft.userText = photoVoiceInput.value;
  });
  const photoVoiceActions = make('div', 'app-photo-voice-actions');
  const photoMicBtn = make('button', 'app-photo-mic-btn', '🎤 语音输入');
  photoMicBtn.type = 'button';
  const photoAnalyzeBtn = make('button', 'app-photo-analyze-btn app-btn-primary', '✨ AI 分析');
  photoAnalyzeBtn.type = 'button';
  photoVoiceActions.append(photoMicBtn, photoAnalyzeBtn);
  photoVoiceBox.append(photoVoiceTop, photoVoiceInput, photoVoiceActions);

  const photoDescription = make('div', 'app-photo-card-text');
  photoScroll.append(photoSlot, photoVoiceBox, photoDescription);
  photoCard.append(photoMoodHeader, photoScroll);

  const backLayers = make('div','app-photo-back-layers');
  backLayers.setAttribute('aria-hidden','true');
  backLayers.append(make('i'),make('i'));
  photoCardShell.prepend(backLayers);
  const controls = make('div','app-photo-pages app-ui');
  const previousPhoto = make('button','','‹');
  const nextPhoto = make('button','','›');
  const photoPosition = make('span','','');
  photoPosition.setAttribute('aria-live','polite');
  controls.append(previousPhoto,photoPosition,nextPhoto);
  el('18_190').append(controls);
  const cameraStack = make('button','app-camera-stack','');
  el('14_175').append(cameraStack);
  act(cameraStack,'查看已拍的照片卡片',() => go('photo'));

  async function startInlineCamera() {
    if (photoSaving) return;
    stopCamera();
    stopInlineCamera();
    inlineCameraActive = true;
    const token = ++inlineCameraToken;
    renderPhoto();
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error();
      const next = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:facingMode}}, audio:false});
      if (token !== inlineCameraToken || route !== 'photo' || !inlineCameraActive) {
        next.getTracks().forEach(track => track.stop());
        return;
      }
      inlineStream = next;
      inlineVideo.srcObject = inlineStream;
      await inlineVideo.play();
    } catch {
      if (token === inlineCameraToken) {
        stopInlineCamera();
        renderPhoto();
        notice('当前页相机暂不可用，可点击“图库上传”选择照片。');
      }
    }
  }
  async function pickPhotoForCurrentCard() {
    if (photoSaving) return;
    stopInlineCamera();
    const draft = photoCards[photoIndex];
    if (!draft) return;
    const [file] = await native('pick', {kind:'image',multiple:false,limit:1});
    if (route === 'photo' && photoCards.includes(draft) && file?.url) {
      draft.file = file;
      draft.analysisStatus = 'pending';
      renderPhoto();
      await analyzePhoto(draft);
    }
  }
  act(photoStartCamBtn, '当前页面拍照', () => startInlineCamera());
  act(photoRetakeBtn, '当前页面重新拍照', () => startInlineCamera());
  act(photoStartGalleryBtn, '从图库上传照片', () => pickPhotoForCurrentCard());
  act(photoReplaceBtn, '从图库更换照片', () => pickPhotoForCurrentCard());
  act(inlineCancelBtn, '关闭当页相机', () => { stopInlineCamera(); renderPhoto(); });
  act(inlineFlipBtn, '翻转前后摄像头', () => {
    facingMode = facingMode === 'environment' ? 'user' : 'environment';
    return startInlineCamera();
  });
  act(inlineCaptureBtn, '当页快门拍照', async () => {
    if (capturePending) return;
    const draft = photoCards[photoIndex];
    if (!draft) return;
    capturePending = true;
    inlineCaptureBtn.disabled = true;
    try {
      const file = await captureVideoFrame(inlineVideo);
      stopInlineCamera();
      if (route === 'photo' && photoCards.includes(draft) && file?.url) {
        draft.file = file;
        renderPhoto();
        await analyzePhoto(draft);
      }
    } finally {
      capturePending = false;
      inlineCaptureBtn.disabled = false;
    }
  });
  act(photoMicBtn, '语音输入相关文字', () => dictate('photo'));
  act(photoAnalyzeBtn, 'DeepSeek 图文心情分析', () => {
    const draft = photoCards[photoIndex];
    if (!draft || draft.analysisStatus === 'pending') return;
    draft.userText = photoVoiceInput.value;
    return analyzePhoto(draft);
  });

  function updatePhotoSpeechUi() {
    const active = pendingMic && route === 'photo';
    photoMicBtn.setAttribute('aria-pressed', String(active));
    photoMicBtn.textContent = active
      ? (speechPhase === 'cloud-transcribing' ? '⏳ 转写中…' : '⏹ 结束语音')
      : '🎤 语音输入';
    photoSpeechStatus.textContent = active ? speechStatusText(speechPhase) : '';
  }
  function updateCameraStack() {
    const count = photoCards.filter(card => Boolean(card.file?.url)).length;
    cameraStack.hidden = !count;
    cameraStack.textContent = count + ' 张照片';
  }
  function renderPhoto() {
    if (!photoCards.length) {
      photoCards.push(createPhotoCard(null));
      photoIndex = 0;
    }
    const draft = photoCards[photoIndex];
    if (!draft) return;
    const primaryMood = draft.moods.length ? mood(draft.moods[0]) : null;
    if (photoCardSurface) {
      photoCardSurface.style.backgroundColor = primaryMood ? primaryMood.bg : '';
    }
    if (primaryMood) {
      photoMoodHeader.hidden = false;
      photoMoodIcon.src = primaryMood.icon;
      photoMoodLabel.textContent = primaryMood.label;
      photoMoodHeader.style.color = primaryMood.color;
      photoMoodHeader.style.backgroundColor = 'rgba(255,255,255,0.78)';
    } else {
      photoMoodHeader.hidden = true;
    }

    el('23_36').textContent = draft.title || (draft.file ? '图文心情分析' : 'AI 图文 Agent');
    el('23_37').textContent = today();

    const hasPhoto = Boolean(draft.file?.url);
    inlineCameraPane.hidden = !inlineCameraActive;
    photoImage.hidden = inlineCameraActive || !hasPhoto;
    photoQuickActions.hidden = inlineCameraActive || !hasPhoto;
    photoEmpty.hidden = inlineCameraActive || hasPhoto;
    if (hasPhoto && photoImage.getAttribute('src') !== draft.file.url) {
      photoImage.src = draft.file.url;
    }

    if (document.activeElement !== photoVoiceInput && photoVoiceInput.value !== draft.userText) {
      photoVoiceInput.value = draft.userText || '';
    }
    photoVoiceInput.disabled = photoSaving;
    photoAnalyzeBtn.disabled = photoSaving || !hasPhoto || draft.analysisStatus === 'pending';
    photoAnalyzeBtn.textContent = draft.analysisStatus === 'pending'
      ? '分析中…'
      : (draft.analysisStatus === 'ready' || draft.analysisStatus === 'edited' ? '✨ 重新分析' : '✨ AI 分析');
    updatePhotoSpeechUi();

    photoDescription.replaceChildren();
    if (draft.analysisStatus === 'idle') {
      photoDescription.append(make('p', 'app-photo-analysis app-photo-hint',
        '拍照或从图库上传照片，并用语音或文字补充想法，DeepSeek Agent 将自动分析心情打上 Tag，并给出评价与建议。'));
    } else if (draft.analysisStatus === 'pending') {
      photoDescription.append(make('p', 'app-photo-analysis app-photo-loading',
        '✨ DeepSeek Agent 正在分析照片、文字与心情…'));
    } else if (draft.analysisStatus === 'error') {
      const status = make('p', 'app-photo-analysis app-photo-error', draft.analysisError);
      const retryRow = make('div', 'app-photo-empty-actions');
      if (draft.needsKey) {
        const keyBtn = make('button', 'app-photo-retry app-btn-primary', '设置 DeepSeek API Key');
        keyBtn.type = 'button';
        act(keyBtn, keyBtn.textContent, async () => {
          if (!await native('configureAi')) return;
          if (photoCards.includes(draft)) await analyzePhoto(draft);
        });
        retryRow.append(keyBtn);
      }
      const retry = make('button', 'app-photo-retry', '重试分析');
      retry.type = 'button';
      act(retry, retry.textContent, async () => {
        if (photoCards.includes(draft)) await analyzePhoto(draft);
      });
      retryRow.append(retry);
      photoDescription.append(status, retryRow);
    } else {
      if (draft.moods.length || draft.moodTags.length) {
        const moodSection = make('section', 'app-agent-section app-agent-moods');
        moodSection.append(make('h3', '', '🏷️ 自动心情 Tag'));
        const row = make('div', 'app-agent-tag-row');
        for (const key of draft.moods) {
          const item = mood(key);
          const pill = make('span', 'app-agent-mood-pill');
          pill.style.background = item.bg;
          pill.style.color = item.color;
          const icon = make('img', '');
          icon.alt = '';
          icon.src = item.icon;
          pill.append(icon, document.createTextNode(item.label));
          row.append(pill);
        }
        for (const tagText of draft.moodTags) {
          row.append(make('span', 'app-agent-tag-chip', '#' + tagText));
        }
        moodSection.append(row);
        if (safeText(draft.moodReason)) {
          moodSection.append(make('p', 'app-agent-mood-reason', draft.moodReason));
        }
        photoDescription.append(moodSection);
      }

      if (safeText(draft.evaluation) || safeText(draft.description)) {
        const evalSection = make('section', 'app-agent-section');
        evalSection.append(make('h3', '', '✨ Agent 评价'));
        if (safeText(draft.description) && safeText(draft.description) !== safeText(draft.evaluation)) {
          evalSection.append(make('p', 'app-agent-caption', draft.description));
        }
        if (safeText(draft.evaluation)) {
          evalSection.append(make('p', 'app-agent-body', draft.evaluation));
        }
        photoDescription.append(evalSection);
      }

      if (Array.isArray(draft.suggestions) && draft.suggestions.length) {
        const adviceSection = make('section', 'app-agent-section');
        adviceSection.append(make('h3', '', '💡 Agent 建议'));
        const list = make('ul', 'app-agent-suggestions');
        for (const item of draft.suggestions) {
          list.append(make('li', '', item));
        }
        adviceSection.append(list);
        photoDescription.append(adviceSection);
      }
    }

    const readyCount = photoCards.filter(card => Boolean(card.file?.url)).length;
    photoPosition.textContent = (photoIndex + 1) + ' / ' + photoCards.length;
    previousPhoto.disabled = photoIndex === 0 || photoSaving;
    nextPhoto.disabled = photoIndex === photoCards.length - 1 || photoSaving;
    controls.hidden = photoCards.length < 2;
    backLayers.hidden = photoCards.length < 2;
    backLayers.lastElementChild.hidden = photoCards.length < 3;
    for (const id of ['43_36','43_40','43_44','43_48']) el(id).setAttribute('aria-disabled', String(photoSaving));
    el('43_44').setAttribute('aria-disabled', String(photoSaving || draft.analysisStatus === 'pending'));
    el('43_40').setAttribute('aria-disabled', String(photoSaving || !readyCount || photoCards.some(card => card.analysisStatus === 'pending')));
  }
  let photoSlide;
  function changePhoto(step) {
    const index = photoIndex + step;
    if (photoSaving || index < 0 || index >= photoCards.length) return;
    stopInlineCamera();
    if (pendingMic && route === 'photo') stopMic();
    photoIndex = index;
    renderPhoto();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches && photoCard.animate) {
      photoSlide?.cancel();
      photoSlide = photoCard.animate(
        [{transform:'translateX(' + step * 12 + 'px)',opacity:.8},{transform:'translateX(0)',opacity:1}],
        {duration:160,easing:'cubic-bezier(0.23, 1, 0.32, 1)'});
    }
  }
  act(previousPhoto,'上一张照片卡片',() => changePhoto(-1));
  act(nextPhoto,'下一张照片卡片',() => changePhoto(1));
  let photoSwipe;
  photoSlot.addEventListener('pointerdown', event => {
    if (inlineCameraActive || event.target.closest('button')) return;
    if (!event.isPrimary || event.button !== 0) return;
    photoSwipe = {id:event.pointerId,x:event.clientX,y:event.clientY};
    photoSlot.setPointerCapture(event.pointerId);
  });
  photoSlot.addEventListener('pointercancel',() => { photoSwipe = null; });
  photoSlot.addEventListener('pointerup',event => {
    if (photoSwipe?.id !== event.pointerId) return;
    const dx = event.clientX-photoSwipe.x;
    const dy = event.clientY-photoSwipe.y;
    photoSwipe = null;
    if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy)*1.4) changePhoto(dx < 0 ? 1 : -1);
  });
  for (const id of ['23_1','18_191']) act(id,'返回 00-The agent', () => go('home','back'));
  act('43_36','删除当前照片卡片', () => {
    if (!photoCards.length || photoSaving) return;
    stopInlineCamera();
    if (pendingMic && route === 'photo') stopMic();
    photoCards.splice(photoIndex,1);
    photoIndex = Math.max(0,Math.min(photoIndex,photoCards.length - 1));
    if (!photoCards.length) {
      photoCards.push(createPhotoCard(null));
      photoIndex = 0;
    }
    renderPhoto();
  });
  act('43_44','编辑当前照片内容与心情标签', () => {
    const draft = photoCards[photoIndex];
    if (!draft || photoSaving || draft.analysisStatus === 'pending') return;
    const title = make('input');
    title.value = draft.title;
    title.maxLength = 100;
    const userNote = make('textarea');
    userNote.value = draft.userText;
    userNote.maxLength = 4000;
    const evalField = make('textarea');
    evalField.value = draft.evaluation;
    evalField.maxLength = 2000;
    const adviceField = make('textarea');
    adviceField.value = (draft.suggestions || []).join('\n');
    adviceField.maxLength = 2000;
    const tagInput = make('input');
    tagInput.value = (draft.moodTags || []).join('、');
    tagInput.placeholder = '例如：治愈、松弛感、温暖';
    tagInput.maxLength = 60;

    const chosenMoods = [...(draft.moods || [])].slice(0, 3);
    const moodGroup = make('div', 'app-dialog-moods');
    const moodGroupLabel = make('span', '', '情绪分类（最多 3 个）');
    const moodOptions = make('div', 'app-dialog-mood-options');
    function renderDialogMoods() {
      moodOptions.replaceChildren();
      for (const key of Object.keys(moods)) {
        const info = mood(key);
        const btn = make('button', 'app-dialog-mood-btn', info.label);
        btn.type = 'button';
        btn.style.background = info.bg;
        btn.style.color = info.color;
        btn.setAttribute('aria-pressed', String(chosenMoods.includes(key)));
        btn.onclick = () => {
          const idx = chosenMoods.indexOf(key);
          if (idx >= 0) chosenMoods.splice(idx, 1);
          else if (chosenMoods.length < 3) chosenMoods.push(key);
          else notice('最多选择 3 个情绪分类。');
          renderDialogMoods();
        };
        moodOptions.append(btn);
      }
    }
    renderDialogMoods();
    moodGroup.append(moodGroupLabel, moodOptions);

    const titleLabel = make('label','','标题');
    const userLabel = make('label','','语音 / 补充文字');
    const tagLabel = make('label','','心情 Tag（用顿号或逗号分隔）');
    const evalLabel = make('label','','Agent 评价');
    const adviceLabel = make('label','','Agent 建议（每行一条）');
    titleLabel.append(title);
    userLabel.append(userNote);
    tagLabel.append(tagInput);
    evalLabel.append(evalField);
    adviceLabel.append(adviceField);
    dialogForm('编辑图文分析与标签',[titleLabel, userLabel, moodGroup, tagLabel, evalLabel, adviceLabel],() => {
      draft.title = title.value.trim();
      draft.userText = userNote.value.trim();
      draft.moods = chosenMoods.length ? [...chosenMoods] : ['calm'];
      draft.moodTags = [...new Set(tagInput.value.split(/[,，、\s]+/).map(item => item.replace(/^#+/, '').trim()).filter(Boolean))].slice(0, 3);
      draft.evaluation = evalField.value.trim();
      draft.suggestions = adviceField.value.split(/\r?\n/).map(item => item.replace(/^[•·\-*]\s*/, '').trim()).filter(Boolean).slice(0, 5);
      draft.text = formatPhotoNoteText(draft);
      if (draft.file) draft.analysisStatus = 'edited';
      renderPhoto();
    },true);
  });
  function followSavedRoute(destination) {
    if (destination === 'stay') { notice('已保存。'); return; }
    if (['notes','home','planet'].includes(destination)) go(destination,'back');
  }
  act('43_40','保存全部照片卡片', async () => {
    const readyCards = photoCards.filter(card => Boolean(card.file?.url));
    if (!readyCards.length || photoSaving || photoCards.some(card => card.analysisStatus === 'pending')) return;
    stopInlineCamera();
    if (pendingMic && route === 'photo') stopMic();
    photoSaving = true;
    renderPhoto();
    try {
      const batch = readyCards.map(card => newNote({
        id: card.id,
        title: card.title || '照片心情记录',
        text: formatPhotoNoteText(card),
        kind: 'photo',
        tags: card.moods.length ? card.moods : ['calm'],
        images: [card.file],
        userText: card.userText,
        description: card.description,
        evaluation: card.evaluation,
        suggestions: card.suggestions,
        moodTags: card.moodTags,
        moodReason: card.moodReason,
      }));
      await appendNotes(batch);
      photoCards = [];
      photoIndex = 0;
      notice('已保存照片、心情标签与 Agent 建议');
      if (route === 'photo') followSavedRoute(settings.photoAfterSave);
    } finally {
      photoSaving = false;
      if (route === 'photo') renderPhoto();
    }
  });
  act('43_48','继续拍下一张', () => {
    if (photoSaving) return;
    stopInlineCamera();
    if (pendingMic && route === 'photo') stopMic();
    openCamera(false);
  });
  function makeRecordThread(screenId, agentAvatar, userAvatar) {
    const list = make('div','app-record-list app-ui');
    list.setAttribute('aria-label','录音对话');
    function turn(role, originalAvatar) {
      const entry = make('section','app-record-turn app-record-' + role);
      const profile = make('div','app-record-profile');
      const avatar = make('button','app-record-avatar');
      avatar.type = 'button';
      const original = el(originalAvatar);
      original.classList.add('app-record-avatar-design');
      const custom = make('img');
      custom.alt = '';
      avatar.append(original, custom);
      const name = make('button','app-record-name');
      name.type = 'button';
      profile.append(avatar, name);
      const messages = make('div','app-record-messages');
      entry.append(profile, messages);
      entry.hidden = true;
      act(avatar, '编辑头像', () => editProfile(role));
      act(name, '编辑名称', () => editProfile(role));
      list.append(entry);
      return {entry, original, custom, name, avatar, messages, role};
    }
    const agent = turn('agent', agentAvatar);
    agent.messages.append(make('article','app-record-prompt','What would you like to record today?'));
    const user = turn('me', userAvatar);
    el(screenId).append(list);
    return {agent, user, list};
  }
  const recordThread = makeRecordThread('37_39','43_18','43_16');
  const reviewThread = makeRecordThread('43_190','43_239','43_242');
  const reviewTurnsBox = make('div', 'app-voice-turns');
  reviewThread.list.append(reviewTurnsBox);
  hide('37_317','37_319','37_320','37_373','37_318','37_321','37_322','37_392','37_355','37_399','37_316',
    '43_229','43_230','43_231','43_232','43_238','43_233','43_234','43_235','43_245','43_246','51_45');
  const recordingStatus = make('p','app-record-status app-ui');
  recordingStatus.setAttribute('role','status');
  const keyboardButton = make('button','app-record-keyboard','文字');
  keyboardButton.type = 'button';
  el('37_39').append(recordingStatus, keyboardButton);

  const reviewStatus = make('p','app-record-status app-review-status app-ui');
  reviewStatus.setAttribute('role','status');
  const reviewKeyboardButton = make('button','app-review-keyboard app-ui','文字输入');
  reviewKeyboardButton.type = 'button';
  el('43_190').append(reviewStatus, reviewKeyboardButton);

  function showRecordTurn(turn, visible, animate) {
    const profile = state.profiles[turn.role];
    turn.name.textContent = profile.name;
    turn.name.setAttribute('aria-label','编辑 ' + profile.name + ' 的名称');
    turn.avatar.setAttribute('aria-label','编辑 ' + profile.name + ' 的头像');
    turn.original.hidden = Boolean(profile.avatar);
    turn.custom.hidden = !profile.avatar;
    if (profile.avatar && turn.custom.getAttribute('src') !== profile.avatar) turn.custom.src = profile.avatar;
    if (visible && turn.entry.hidden && animate) animateMessage(turn.entry);
    turn.entry.hidden = !visible;
  }
  function animateMessage(node, delay = 0) {
    node.classList.add('app-record-enter');
    node.style.setProperty('--message-delay', `${delay}ms`);
    node.addEventListener('animationend', () => node.classList.remove('app-record-enter'), {once:true});
  }
  function formatVoiceNoteText(turn) {
    const parts = [];
    if (safeText(turn.userText)) parts.push('【我的发言】\n' + safeText(turn.userText));
    if (safeText(turn.analysis)) parts.push('【DeepSeek 分析】\n' + safeText(turn.analysis));
    if (Array.isArray(turn.suggestions) && turn.suggestions.length) {
      parts.push('【实用建议】\n' + turn.suggestions.map(item => '• ' + item).join('\n'));
    }
    return parts.join('\n\n') || safeText(turn.userText);
  }
  function deleteVoiceTurn(turnId) {
    const before = eventDrafts.length;
    eventDrafts = eventDrafts.filter(item => item.id !== turnId);
    deletedEvents.delete(turnId);
    if (!eventDrafts.length) reviewDeleting = false;
    renderReview();
    if (eventDrafts.length < before) notice('已删除该对话');
  }
  function toggleTurnSelection(turnId) {
    if (deletedEvents.has(turnId)) deletedEvents.delete(turnId);
    else deletedEvents.add(turnId);
    renderReview();
  }
  function voiceTurnNode(turn) {
    const selected = deletedEvents.has(turn.id);
    const block = make('section', 'app-voice-turn' + (selected ? ' is-selected' : ''));
    block.dataset.turnId = turn.id;
    block.onclick = event => {
      if (event.target.closest('button, input, label')) return;
      toggleTurnSelection(turn.id);
    };

    const userRow = make('div', 'app-wx-row is-me');
    const userCol = make('div', 'app-wx-col');
    const head = make('div', 'app-voice-turn-head');
    const actions = make('div', 'app-voice-turn-actions');
    if (reviewDeleting || selected) {
      const checkLabel = make('label', 'app-voice-select-label');
      const check = make('input');
      check.type = 'checkbox';
      check.checked = selected;
      check.setAttribute('aria-label', '选择删除该对话');
      check.onchange = () => toggleTurnSelection(turn.id);
      checkLabel.append(check, document.createTextNode('已选'));
      actions.append(checkLabel);
    }
    const delBtn = make('button', 'app-voice-turn-del', '删除');
    delBtn.type = 'button';
    act(delBtn, '直接删除这条对话', () => deleteVoiceTurn(turn.id));
    actions.append(delBtn);
    const meTag = make('span', 'app-voice-role-label', state.profiles.me.name);
    head.append(actions, meTag);
    const userBubble = make('article', 'app-voice-user-bubble');
    userBubble.append(make('p', '', turn.userText));
    userCol.append(head, userBubble);
    const meAvatarBtn = make('button', 'app-wx-avatar');
    meAvatarBtn.type = 'button';
    const meAvatarImg = make('img', '');
    meAvatarImg.alt = state.profiles.me.name;
    meAvatarImg.src = avatarForRole('me');
    meAvatarBtn.append(meAvatarImg);
    act(meAvatarBtn, '编辑 ' + state.profiles.me.name + ' 的头像', () => editProfile('me'));
    userRow.append(userCol, meAvatarBtn);

    const aiRow = make('div', 'app-wx-row is-other');
    const aiAvatarBtn = make('button', 'app-wx-avatar');
    aiAvatarBtn.type = 'button';
    const aiAvatarImg = make('img', '');
    aiAvatarImg.alt = state.profiles.agent.name;
    aiAvatarImg.src = avatarForRole('agent');
    aiAvatarBtn.append(aiAvatarImg);
    act(aiAvatarBtn, '编辑 ' + state.profiles.agent.name + ' 的头像', () => editProfile('agent'));
    const aiWrap = make('div', 'app-wx-col app-voice-ai-wrap');
    const aiHead = make('div', 'app-voice-ai-head');
    aiHead.append(make('span', 'app-voice-role-label is-ai', state.profiles.agent.name));
    if (turn.status === 'ready' && turn.moods.length) {
      const pills = make('div', 'app-voice-mood-pills');
      for (const key of turn.moods) {
        const m = mood(key);
        const pill = make('small', '', m.label);
        pill.style.background = m.bg;
        pill.style.color = m.color;
        pills.append(pill);
      }
      aiHead.append(pills);
    }
    const primary = turn.moods.length ? mood(turn.moods[0]) : null;
    const aiBubble = make('article', 'app-voice-ai-bubble');
    if (primary && turn.status === 'ready') {
      aiBubble.style.background = primary.bg;
      aiBubble.style.color = primary.color;
    }
    if (turn.status === 'pending') {
      aiBubble.classList.add('is-pending');
      aiBubble.append(make('p', '', '✨ DeepSeek 正在分析你的输入并生成建议…'));
    } else if (turn.status === 'error') {
      aiBubble.classList.add('is-error');
      aiBubble.append(make('p', '', turn.error || '分析未完成，请重试。'));
      const errBtns = make('div', 'app-voice-err-actions');
      if (turn.needsKey) {
        const keyBtn = make('button', 'app-btn-primary', '设置 DeepSeek API Key');
        keyBtn.type = 'button';
        act(keyBtn, keyBtn.textContent, async () => {
          if (!await native('configureAi')) return;
          if (eventDrafts.includes(turn)) await requestVoiceReply(turn, recordingVersion);
        });
        errBtns.append(keyBtn);
      }
      const retryBtn = make('button', '', '重试分析');
      retryBtn.type = 'button';
      act(retryBtn, '重试 DeepSeek 分析', () => {
        if (eventDrafts.includes(turn)) return requestVoiceReply(turn, recordingVersion);
      });
      errBtns.append(retryBtn);
      aiBubble.append(errBtns);
    } else {
      if (safeText(turn.title)) aiBubble.append(make('h3', '', turn.title));
      if (safeText(turn.analysis)) {
        const evalBlock = make('div', 'app-voice-reply-section');
        evalBlock.append(make('strong', '', '✨ 分析'), make('p', '', turn.analysis));
        aiBubble.append(evalBlock);
      }
      if (Array.isArray(turn.suggestions) && turn.suggestions.length) {
        const adviceBlock = make('div', 'app-voice-reply-section');
        adviceBlock.append(make('strong', '', '💡 建议'));
        const ul = make('ul', 'app-voice-advice-list');
        for (const item of turn.suggestions) ul.append(make('li', '', item));
        adviceBlock.append(ul);
        aiBubble.append(adviceBlock);
      }
    }
    aiWrap.append(aiHead, aiBubble);
    aiRow.append(aiAvatarBtn, aiWrap);
    block.append(userRow, aiRow);
    return block;
  }
  function renderRecord() {
    showRecordTurn(recordThread.agent, recordPromptReady, true);
    recordThread.user.messages.replaceChildren();
    if (recordingText) {
      recordThread.user.messages.append(make('article', 'app-voice-user-bubble', recordingText));
    }
    showRecordTurn(recordThread.user, Boolean(recordingText), true);
    const status = pendingMic && route === 'record'
      ? speechStatusText(speechPhase)
      : recordAnalyzing ? '正在生成分析与建议…' : '点击下方麦克风开始录音';
    recordingStatus.textContent = status;
    recordingStatus.hidden = !status;
    el('37_256').setAttribute('aria-pressed', String(pendingMic && route === 'record'));
  }
  function renderReview(scrollToBottom = false) {
    const scroll = reviewThread.list.scrollTop;
    showRecordTurn(reviewThread.agent, true, false);
    showRecordTurn(reviewThread.user, false, false);
    reviewTurnsBox.replaceChildren(...eventDrafts.map(turn => voiceTurnNode(turn)));
    if (!eventDrafts.length) {
      reviewTurnsBox.append(make('p', 'app-voice-empty', '对话已清空，点击下方麦克风开始新的语音输入。'));
    }
    reviewThread.list.scrollTop = scrollToBottom ? reviewThread.list.scrollHeight : scroll;
    const status = pendingMic && route === 'review'
      ? speechStatusText(speechPhase)
      : eventDrafts.some(item => item.status === 'pending')
        ? 'DeepSeek 正在生成分析与建议…'
        : reviewDeleting
          ? '点选要删除的对话，再点 Delete 直接删除'
          : '点击麦克风开始说话，再点结束';
    reviewStatus.textContent = status;
    reviewStatus.hidden = !status;
    el('43_294').setAttribute('aria-pressed', String(pendingMic && route === 'review'));
    el('43_270').setAttribute('aria-pressed', String(reviewDeleting || deletedEvents.size > 0));
    el('43_275').textContent = deletedEvents.size ? 'Delete (' + deletedEvents.size + ')' : 'Delete';
    const anyPending = eventDrafts.some(item => item.status === 'pending');
    el('43_284').setAttribute('aria-disabled', String(reviewSaving || anyPending || !eventDrafts.length));
  }
  function typedBox(owner, handler) {
    const form = make('form','app-typed app-ui');
    form.hidden = true;
    const text = make('textarea');
    text.rows = 1;
    text.maxLength = 10000;
    text.placeholder = '输入文字';
    text.setAttribute('enterkeyhint', 'send');
    text.setAttribute('aria-label', '输入文字');
    const send = make('button','','发送');
    form.append(text,send);
    form.onsubmit = async event => {
      event.preventDefault();
      const value = text.value.trim();
      if (!value) return;
      send.disabled = true;
      try { await handler(value); text.value = ''; show(false); }
      catch (error) { report(error); }
      finally { send.disabled = false; }
    };
    el(owner).append(form);
    function show(visible) {
      form.hidden = !visible;
      el(owner).toggleAttribute('data-composer-open', visible);
      fit();
    }
    return {
      open(value, focus = true) {
        if (value) text.value = value;
        show(true);
        if (focus) text.focus({preventScroll:true});
      },
      reset() { text.value = ''; show(false); },
      isOpen() { return !form.hidden; },
    };
  }
  async function requestVoiceReply(turn, version) {
    if (!turn || !eventDrafts.includes(turn)) return;
    turn.status = 'pending';
    turn.error = '';
    turn.needsKey = false;
    recordAnalyzing = true;
    if (route === 'review') renderReview(true);
    try {
      const history = [];
      for (const prev of eventDrafts) {
        if (prev.id === turn.id) break;
        if (safeText(prev.userText)) history.push({role: 'user', text: prev.userText});
        const replySummary = [prev.analysis, ...(prev.suggestions || [])].filter(Boolean).join('\n');
        if (replySummary) history.push({role: 'assistant', text: replySummary});
      }
      const reply = await native('ai', {
        operation: 'voiceAnalyze',
        data: {transcript: turn.userText, history: history.slice(-10)},
      });
      if (version !== recordingVersion || !eventDrafts.includes(turn)) return;
      const analysis = safeText(reply?.analysis || reply?.text);
      const suggestions = Array.isArray(reply?.suggestions)
        ? reply.suggestions.map(safeText).filter(Boolean).slice(0, 5)
        : [];
      if (!analysis && !suggestions.length) throw new Error('DeepSeek 没有返回分析与建议，请重试。');
      const rawMoods = Array.isArray(reply?.moods) ? reply.moods : [];
      const normalizedMoods = [...new Set(rawMoods.map(item => mood(item).key))].slice(0, 3);
      turn.title = safeText(reply?.title).slice(0, 100) || turn.userText.slice(0, 18);
      turn.analysis = analysis;
      turn.suggestions = suggestions;
      turn.moods = normalizedMoods.length ? normalizedMoods : ['calm'];
      turn.status = 'ready';
    } catch (error) {
      if (version !== recordingVersion || !eventDrafts.includes(turn)) return;
      const msg = error?.message || 'DeepSeek 分析失败，请重试。';
      turn.status = 'error';
      turn.error = msg;
      turn.needsKey = msg.includes('API Key') || msg.includes('密钥');
    } finally {
      if (version === recordingVersion) {
        recordAnalyzing = eventDrafts.some(item => item.status === 'pending');
        if (route === 'review') renderReview(true);
        if (route === 'record') renderRecord();
      }
    }
  }
  async function submitVoiceTurn(value) {
    const clean = safeText(value);
    if (!clean) return;
    stopMic();
    const version = recordingVersion;
    recordingText = clean;
    const turn = {
      id: uid(),
      userText: clean,
      title: '',
      analysis: '',
      suggestions: [],
      moods: [],
      status: 'pending',
      error: '',
      needsKey: false,
    };
    eventDrafts.push(turn);
    reviewDeleting = false;
    if (route !== 'review') go('review', 'instant');
    renderReview(true);
    await requestVoiceReply(turn, version);
  }
  const recordTyped = typedBox('37_39', submitVoiceTurn);
  const reviewTyped = typedBox('43_190', submitVoiceTurn);
  function speechStatusText(stage) {
    return {
      preparing: '正在准备录音…',
      system: '正在录音，说完后再点麦克风结束',
      'cloud-recording': '正在录音，说完后再点麦克风结束',
      'cloud-transcribing': '正在转写语音…',
      stopping: '正在结束录音并转写…',
    }[stage] || '';
  }
  function updateSpeechStatus(stage) {
    speechPhase = stage;
    if (route === 'record') renderRecord();
    if (route === 'review') renderReview(false);
    if (route === 'friend') el('51_56').textContent = speechStatusText(stage) || '点此打开文字输入';
    if (route === 'photo') updatePhotoSpeechUi();
  }
  window.aiMeSpeechStatus = stage => { if (pendingMic) updateSpeechStatus(stage); };
  async function dictate(kind) {
    if ((kind === 'record' || kind === 'review') && reviewSaving) return;
    if (kind === 'photo' && photoSaving) return;
    if (pendingMic) {
      if (speechPhase === 'cloud-transcribing' || speechPhase === 'stopping') return;
      updateSpeechStatus('stopping');
      await native('stopSpeech');
      return;
    }
    const targetCard = kind === 'photo' ? photoCards[photoIndex] : null;
    if (kind === 'photo' && !targetCard) return;
    const isVoice = kind === 'record' || kind === 'review';
    const session = kind === 'friend' ? chatSession : kind === 'photo' ? ++photoSpeechSession : recordingVersion;
    const capture = ++speechVersion;
    photoSpeechCard = targetCard;
    pendingMic = true;
    updateSpeechStatus('preparing');
    try {
      const value = safeText(await native('speech'));
      const activeSession = kind === 'friend' ? chatSession : kind === 'photo' ? photoSpeechSession : recordingVersion;
      if (capture !== speechVersion || kind !== route || session !== activeSession) return;
      pendingMic = false;
      photoSpeechCard = null;
      updateSpeechStatus('');
      if (!value) throw new Error('没有识别到语音，请重试。');
      if (isVoice) await submitVoiceTurn(value);
      else if (kind === 'photo') {
        if (!photoCards.includes(targetCard)) return;
        const base = safeText(photoVoiceInput.value || targetCard.userText);
        targetCard.userText = base ? base + '\n' + value : value;
        if (photoCards[photoIndex] === targetCard) photoVoiceInput.value = targetCard.userText;
        if (targetCard.file?.url) {
          notice('语音已转写，正在结合照片进行 AI 分析…');
          await analyzePhoto(targetCard);
        } else {
          notice('语音已填入，请当页拍照或从图库上传照片。');
        }
      } else await sendChat(value);
    } catch (error) {
      if (capture === speechVersion && kind === route) {
        pendingMic = false;
        photoSpeechCard = null;
        updateSpeechStatus('');
        report(error);
        if (kind === 'photo') photoVoiceInput.focus({preventScroll:true});
        else if (kind === 'record') recordTyped.open('', false);
        else if (kind === 'review') reviewTyped.open('', false);
        else friendTyped.open('', false);
      }
    } finally {
      if (capture === speechVersion) {
        pendingMic = false;
        photoSpeechCard = null;
        updateSpeechStatus('');
      }
    }
  }
  function openRecord() {
    clearTimeout(recordIntroTimer);
    stopMic();
    recordingVersion++;
    recordingText = '';
    eventDrafts = [];
    deletedEvents = new Set();
    reviewDeleting = false;
    recordPromptReady = true;
    recordAnalyzing = false;
    recordTyped.reset();
    reviewTyped.reset();
    go('record');
  }
  act('37_256', '开始或停止录音', () => dictate('record'));
  act('43_294', '开始或停止录音', () => dictate('review'));
  act(keyboardButton, '打开文字输入', () => {
    stopMic();
    renderRecord();
    recordTyped.open();
  });
  act(reviewKeyboardButton, '打开文字输入', () => {
    stopMic();
    renderReview(false);
    reviewTyped.open();
  });
  act('37_342','返回 00-The agent', () => go('home','back'));
  act('43_254','返回 00-The agent', () => go('home','back'));
  act('43_270','删除指定对话', () => {
    if (!eventDrafts.length) {
      reviewDeleting = false;
      deletedEvents.clear();
      renderReview(false);
      return notice('当前没有可删除的对话。');
    }
    if (deletedEvents.size > 0) {
      const count = deletedEvents.size;
      eventDrafts = eventDrafts.filter(turn => !deletedEvents.has(turn.id));
      deletedEvents.clear();
      reviewDeleting = false;
      renderReview(false);
      return notice('已删除 ' + count + ' 条对话');
    }
    if (eventDrafts.length === 1) {
      eventDrafts = [];
      deletedEvents.clear();
      reviewDeleting = false;
      renderReview(false);
      return notice('已删除该对话');
    }
    reviewDeleting = !reviewDeleting;
    renderReview(false);
    if (reviewDeleting) notice('请点选要删除的对话，再点 Delete 立即删除');
  });
  act('43_284','保存对话笔记', async () => {
    if (reviewSaving || eventDrafts.some(item => item.status === 'pending')) return;
    if (!eventDrafts.length) return notice('当前没有可保存的对话。');
    reviewSaving = true;
    renderReview(false);
    try {
      const batch = eventDrafts.map(turn => newNote({
        id: turn.id,
        title: turn.title || turn.userText.slice(0, 18) || '语音对话记录',
        text: formatVoiceNoteText(turn),
        kind: 'event',
        tags: turn.moods.length ? turn.moods : ['calm'],
        userText: turn.userText,
        evaluation: turn.analysis,
        suggestions: turn.suggestions,
      }));
      await appendNotes(batch);
      eventDrafts = [];
      deletedEvents.clear();
      reviewDeleting = false;
      notice('已保存语音对话与 AI 建议');
      if (route === 'review') go('home','back');
    } finally {
      reviewSaving = false;
      if (route === 'review') renderReview(false);
    }
  });
  const createContext = make('div','app-create-context app-ui');
  createContext.setAttribute('aria-label','Photo-Context-Glow');
  const createResults = make('div','app-create-results app-ui');
  createResults.setAttribute('aria-label','Photo-Context');
  createResults.setAttribute('aria-live','polite');
  el('18_224').append(createContext,createResults);
  hide('28_27','28_96','28_97','28_79','28_84','28_91','28_95','28_24','32_84');
  const createBack = make('button','app-create-back','‹');
  createBack.type = 'button';
  el('18_224').append(createBack);
  act(createBack,'返回 03-thought-of-the-day',() => go('planet','back'));
  const compactContext = () => context.map(note => ({title:note.title,text:note.text,moods:note.moods}));
  const contextKey = () => JSON.stringify(context.map(note => [note.id,note.title,note.text,note.moods]));
  function renderCreate() {
    const key = contextKey();
    createContext.replaceChildren(...context.map(note => {
      const tag = mood(note.moods?.[0]);
      const chip = make('span','app-context-chip',note.title || note.text.slice(0,24));
      chip.style.background = tag.bg;
      chip.style.color = tag.color;
      return chip;
    }));
    if (!context.length) { createResults.replaceChildren(make('p','','请在星球上选择事件。')); return; }
    if (creationKey !== key) {
      creationKey = key;
      creationResult = {pending:true};
      native('ai',{operation:'create',data:{notes:compactContext()}})
        .then(response => {
          const kinds = new Set(['文案','行动建议','日程规划','生活灵感']);
          const items = (Array.isArray(response?.items) ? response.items : [])
            .filter(item => kinds.has(item.kind) && safeText(item.text)).slice(0,4);
          if (!items.length) throw new Error('模型没有返回可显示的创作内容。');
          if (creationKey === key) creationResult = {items};
        })
        .catch(error => { if (creationKey === key) creationResult = {error:error.message}; })
        .finally(() => { if (route === 'create') renderCreate(); });
    }
    if (creationResult?.pending) {
      createResults.replaceChildren(make('p','','正在生成内容…'));
      return;
    }
    if (creationResult?.error) {
      const retry = make('button','','重试');
      act(retry,'重试生成', () => { creationKey = ''; renderCreate(); });
      createResults.replaceChildren(make('p','',creationResult.error),retry);
      return;
    }
    createResults.replaceChildren(...creationResult.items.map(item => {
      const block = make('section');
      block.append(make('h3','',item.kind),make('p','',item.text));
      return block;
    }));
  }
  act('32_58','Need help', () => {
    if (!context.length) return notice('请先选择 Glow 事件。');
    go('help');
  });
  act('32_69','Go back', () => go('create','back'));

  const chatList = make('div','app-chat-list app-ui');
  chatList.setAttribute('aria-live','polite');
  el('43_315').append(chatList);
  hide('43_354','43_355','43_356','43_357','43_358','43_359','43_363','43_364','43_367','45_1');
  let chatError = '';
  let chatSavePending = false;
  let chatSaved = false;
  let chatNoteId;
  function renderChat() {
    if (!friend) return;
    chatList.replaceChildren(...chat.map(message => {
      const isUser = message.role === 'user';
      const row = make('div', 'app-wx-row ' + (isUser ? 'is-me' : 'is-other'));
      const avatar = make('button', 'app-wx-avatar');
      avatar.type = 'button';
      const img = make('img', '');
      img.alt = isUser ? state.profiles.me.name : friend[2];
      img.src = isUser ? avatarForRole('me') : friend[3];
      avatar.append(img);
      if (isUser) act(avatar, '编辑 ' + state.profiles.me.name + ' 的头像', () => editProfile('me'));
      else avatar.disabled = true;
      const col = make('div', 'app-wx-col');
      const sender = make('span', 'app-wx-sender', isUser ? state.profiles.me.name : friend[2]);
      const bubble = make('article', isUser ? 'user' : '');
      bubble.append(make('p', '', message.text));
      col.append(sender, bubble);
      if (isUser) row.append(col, avatar);
      else row.append(avatar, col);
      return row;
    }));
    if (chatPending) {
      const row = make('div', 'app-wx-row is-other');
      const avatar = make('button', 'app-wx-avatar');
      avatar.type = 'button';
      avatar.disabled = true;
      const img = make('img', '');
      img.alt = friend[2];
      img.src = friend[3];
      avatar.append(img);
      const col = make('div', 'app-wx-col');
      col.append(make('span', 'app-wx-sender', friend[2]), make('article', 'is-pending', '正在回应…'));
      row.append(avatar, col);
      chatList.append(row);
    }
    if (chatError) {
      const retry = make('button','','重试');
      act(retry,'重试这次对话', () => requestFriend());
      chatList.append(make('p','',chatError),retry);
    }
    chatList.scrollTop = chatList.scrollHeight;
    el('43_381').setAttribute('aria-disabled', String(chatSavePending || chatSaved || !chat.some(message => message.role === 'assistant')));
    el('43_386').setAttribute('aria-disabled', String(chatPending || chatSavePending || chatSaved));
  }
  function openFriend(entry) {
    if (!context.length) return notice('请先选择 Glow 事件。');
    friend = entry;
    chat = [];
    chatError = '';
    chatPending = false;
    chatSavePending = false;
    chatSaved = false;
    chatNoteId = uid();
    chatSession++;
    friendTyped.reset();
    el('51_56').textContent = '点此打开文字输入';
    go('friend');
    void requestFriend();
  }
  async function requestFriend() {
    if (chatPending || chatSavePending || chatSaved || !friend || route !== 'friend') return;
    chatPending = true;
    chatError = '';
    const session = chatSession;
    renderChat();
    try {
      const reply = await native('ai',{operation:'friend',data:{
        person:friend[1], notes:compactContext(), messages:chat.slice(-20),
      }});
      if (session !== chatSession || route !== 'friend') return;
      const result = safeText(reply?.text);
      if (!result) throw new Error('朋友暂未返回回复。');
      chat.push({role:'assistant',text:result});
    } catch (error) {
      if (session === chatSession && route === 'friend') chatError = error.message;
    } finally {
      if (session === chatSession) { chatPending = false; if (route === 'friend') renderChat(); }
    }
  }
  async function sendChat(value) {
    if (chatPending || chatSavePending || chatSaved || !friend || route !== 'friend') return;
    chat.push({role:'user',text:value});
    await requestFriend();
  }
  const friendTyped = typedBox('43_315',sendChat);
  friends.forEach(entry => {
    const card = el(entry[0]);
    if (card) {
      card.classList.add('app-help-card');
      const oldArt = card.querySelector('[class^="Pixso-vector"]');
      if (oldArt) oldArt.hidden = true;
      const portrait = make('img', 'app-help-avatar');
      portrait.src = entry[3];
      portrait.alt = entry[2];
      portrait.loading = 'lazy';
      card.append(portrait);
    }
    act(entry[0], entry[2], () => openFriend(entry));
  });
  hide('3_8','3_162','3_235','6_402','37_44','43_195','14_180','18_192','18_193','18_194','18_195',
    '18_226','18_227','18_228','18_229','32_33','32_34','32_35','32_36','43_320');
  act('32_302','随机选一位朋友',() => openFriend(friends[Math.floor(Math.random()*friends.length)]));
  act('43_375','打开文字输入', () => { if (!chatSavePending && !chatSaved) friendTyped.open(); });
  act('43_386','继续聊天', () => dictate('friend'));
  act('43_372','返回 00-The agent', () => { chatSession++; go('home','back'); });
  act('43_376','放弃聊天并返回 Helping', () => {
    if (chatSavePending) return;
    chatSession++;
    chat = [];
    chatError = '';
    go('help','back');
  });
  act('43_381','保存聊天摘要', async () => {
    if (!settings.chatAfterSave) return notice('聊天保存后的返回页面待确认。');
    if (chatSavePending || chatSaved || !friend || !chat.some(message => message.role === 'assistant')) return;
    const session = chatSession;
    const noteId = chatNoteId;
    const name = friend[2];
    chatSavePending = true;
    renderChat();
    try {
      const result = await native('ai',{operation:'summarize',data:{person:friend[1],messages:chat.slice(-60)}});
      const text = safeText(result?.text);
      if (!text) throw new Error('模型没有生成聊天摘要。');
      if (route !== 'friend' || session !== chatSession) return;
      await appendNotes([newNote({id:noteId,title:'和'+name+'的聊天',text,kind:'chat'})]);
      chatSaved = true;
      followSavedRoute(settings.chatAfterSave);
    } finally {
      if (session === chatSession) { chatSavePending = false; if (route === 'friend') renderChat(); }
    }
  });

  const sampleHomeNodes = ['6_369','6_374','3_268','6_380','6_387','23_51'];
  hide(...sampleHomeNodes);
  const homeEvents = make('div','app-home-entries app-ui');
  el('3_229').append(homeEvents);

  const homeAgentMorning = make('button', 'app-home-agent-pill app-ui', '✨ 图文心情 Agent');
  homeAgentMorning.type = 'button';
  el('6_83').append(homeAgentMorning);
  const homeAgentCards = make('button', 'app-home-agent-pill app-home-agent-pill-cards app-ui', '✨ 图文 Agent');
  homeAgentCards.type = 'button';
  el('3_229').append(homeAgentCards);
  act(homeAgentMorning, '打开图文心情 Agent', () => openPhotoAgent());
  act(homeAgentCards, '打开图文心情 Agent', () => openPhotoAgent());

  homeMenu = make('div', 'app-home-menu app-ui');
  homeMenu.hidden = true;
  const homeMenuAgent = make('button', '', '✨ 图文心情 Agent');
  homeMenuAgent.type = 'button';
  const homeMenuKey = make('button', '', 'DeepSeek API Key');
  homeMenuKey.type = 'button';
  act(homeMenuAgent, '打开图文心情 Agent', () => { homeMenu.hidden = true; openPhotoAgent(); });
  act(homeMenuKey, '配置 DeepSeek API Key', () => { homeMenu.hidden = true; return native('configureAi'); });
  homeMenu.append(homeMenuAgent, homeMenuKey);
  el('3_229').append(homeMenu);
  act('28_6', '首页菜单', () => { homeMenu.hidden = !homeMenu.hidden; });

  function renderHome() {
    const latest = state.notes.filter(item => item.date === today()).slice(-6).reverse();
    homeEvents.replaceChildren(...latest.map(note => {
      const tag = mood(note.moods?.[0]);
      const card = make('article');
      card.style.background = tag.bg;
      card.style.color = tag.color;
      card.append(make('h3','',note.title),make('p','',note.evaluation || note.text));
      if (note.moods?.length || note.moodTags?.length) {
        const badges = make('div', 'app-home-card-tags');
        for (const key of (note.moods || []).slice(0, 2)) {
          badges.append(make('small', '', mood(key).label));
        }
        for (const label of (note.moodTags || []).slice(0, 2)) {
          badges.append(make('small', '', '#' + label));
        }
        card.append(badges);
      }
      if (note.images?.[0]?.url) {
        const image = make('img');
        image.alt = '笔记照片';
        image.src = note.images[0].url;
        card.append(image);
      }
      return card;
    }));
    const newestMood = latest.find(note => note.moods?.length);
    if (newestMood) {
      const tag = mood(newestMood.moods[0]);
      el('51_34').textContent = tag.label;
      el('51_34').style.color = tag.color;
      el('14_164').style.setProperty('--home-mood', 'url("' + new URL(tag.icon, document.baseURI).href + '")');
      el('14_164').classList.add('app-home-mood');
    }
  }
  const homeActions = [
    ['23_9','37_225','New note',openCamera],
    ['23_14','37_230','Record',openRecord],
    ['30_7','14_129','Go-My-Notes',() => go('notes')],
    ['30_12','14_135','Go-Planet',() => go('planet')],
  ];
  for (const [empty,filled,label,tap] of homeActions) for (const id of [empty,filled]) act(id,label,tap);
  act('18_6','返回 00-The agent', () => go('agent','back'));
  act('14_164','查看今日卡片', () => { if (state.notes.length) go('cards'); });

  function render() {
    if (route === 'home' || route === 'agent' || route === 'cards') renderHome();
    if (route === 'notes') notePlanet?.renderNotes();
    if (route === 'planet') notePlanet?.renderPlanet();
    if (route === 'photo') renderPhoto();
    if (route === 'record') renderRecord();
    if (route === 'review') renderReview();
    if (route === 'create') renderCreate();
    if (route === 'friend') renderChat();
    if (['record','review'].includes(route)) profiles();
  }
  const contextApi = {
    el, act, go, state, persist, native, today, notice, editProfile, mood,
    openRecord, openCamera, openPhotoAgent, analyzePhotoData, captureVideoFrame, formatPhotoNoteText,
    stopCameras: () => { stopCamera(); stopInlineCamera(); }, settings,
  };
  const defaults = make('div','app-start-gate app-ui','首页样式尚未确认。');
  defaults.id = 'app-start-gate';
  artboard.append(defaults);
  for (const frame of artboard.children) { frame.dataset.appScreen = ''; frame.hidden = true; frame.inert = true; }
  if (typeof window.initNotesPlanet === 'function') notePlanet = window.initNotesPlanet(contextApi);
  const previousBack = window.aiMeBack;
  window.aiMeBack = () => {
    if (homeMenu && !homeMenu.hidden) { homeMenu.hidden = true; return; }
    if (route === 'photo' && inlineCameraActive) { stopInlineCamera(); renderPhoto(); return; }
    if (route === 'notes' && notePlanet?.closeNotesOverlay()) return;
    return previousBack();
  };
  function applyState(saved) {
    if (!saved || typeof saved !== 'object') return;
    state.notes = Array.isArray(saved.notes) ? saved.notes : [];
    state.planetPins = saved.planetPins && typeof saved.planetPins === 'object' ? saved.planetPins : {};
    for (const role of ['me','agent']) if (safeText(saved.profiles?.[role]?.name)) state.profiles[role] = saved.profiles[role];
  }
  window.addEventListener('resize',fit);
  window.visualViewport?.addEventListener('resize',fit);
  window.visualViewport?.addEventListener('scroll',fit);
  document.addEventListener('focusin', () => requestAnimationFrame(fit));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && route === 'camera') stopCamera();
    if (document.hidden && route === 'photo' && inlineCameraActive) { stopInlineCamera(); renderPhoto(); }
    if (!document.hidden && route === 'camera') void startCamera();
  });
  fit();
  native('load').then(applyState).catch(report).finally(() => go('home'));
})();




