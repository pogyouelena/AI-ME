(() => {
  'use strict';

  window.initNotesPlanet = function initNotesPlanet(api) {
    const { el, act, state } = api;
    const notesScreen = el('3_2');
    const planetScreen = el('3_157');
    const orbit = el('18_57');
    const moodKeys = ['joy', 'embarrassment', 'fear', 'anxiety', 'disgust', 'calm'];
    const halos = {
      joy: 'ColoredHalo3.svg', embarrassment: 'ColoredHalo4.svg', fear: 'ColoredHalo5.svg',
      anxiety: 'ColoredHalo1.svg', disgust: 'ColoredHalo6.svg', calm: 'ColoredHalo.svg',
    };
    const notePins = new Set();
    const selectedGlow = new Set();
    const orbitPositions = [[32, 33], [69, 28], [20, 49], [51, 64], [79, 54], [34, 72]];
    const noteCards = ['14_293', '14_294', '3_282', '14_296', '31_22', '31_97', '31_102',
      '3_125', '3_49', '3_71', '3_95', '3_101', '3_110', '3_135', '31_86', '31_44', '30_37', '31_16'];
    const sampleGlows = ['18_121', '18_126', '18_131', '18_136', '18_151', '28_74', '28_101', '28_104', '28_107'];
    for (const id of [...noteCards, ...sampleGlows]) el(id)?.classList.add('notes-planet-sample');

    let notesFilter = 'all';
    let searchText = '';
    let showSearch = false;
    let pinMode = false;
    let pinBusy = false;
    let glowMode = false;
    let planetDate = api.today();
    let activeDialog = null;
    let initialFocus = null;
    let cancelEditorMedia = null;

    function node(tag, className, text) {
      const result = document.createElement(tag);
      if (className) result.className = className;
      if (text !== undefined) result.textContent = text;
      return result;
    }

    function button(text, className, callback) {
      const result = node('button', className, text);
      result.type = 'button';
      if (callback) result.addEventListener('click', callback);
      return result;
    }

    function textDate(date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return date || '';
      const [year, month, day] = date.split('-').map(Number);
      return year + '年' + month + '月' + day + '日';
    }

    function shiftDate(date, delta) {
      const [year, month, day] = date.split('-').map(Number);
      const time = new Date(Date.UTC(year, month - 1, day + delta, 12));
      return time.toISOString().slice(0, 10);
    }

    function moodOf(key) {
      return key ? api.mood(key) : null;
    }

    function moodPill(key, callback) {
      const mood = moodOf(key);
      const pill = callback
        ? button(mood.label || key, 'np-mood-pill', callback)
        : node('span', 'np-mood-pill', mood.label || key);
      pill.style.setProperty('--mood-color', mood.color);
      pill.style.setProperty('--mood-bg', mood.bg);
      return pill;
    }

    function noteTitle(note) {
      return note.title || '未命名笔记';
    }

    function sourceURL(raw) {
      if (!raw) return '';
      try {
        const parsed = new URL(raw, window.location.href);
        // Android supplies attachment URLs through the local app origin.
        if (parsed.origin === window.location.origin || parsed.protocol === 'data:' || parsed.protocol === 'blob:') {
          return parsed.href;
        }
      } catch (_) {}
      return '';
    }

    function imageFor(image, className, label) {
      const item = node('img', className);
      item.src = sourceURL(image.url);
      item.alt = label || image.name || '笔记图片';
      item.loading = 'lazy';
      return item;
    }

    function closeMenu() {
      menu.hidden = true;
      el('3_34')?.setAttribute('aria-expanded', 'false');
    }

    function closeNotesOverlay() {
      if (activeDialog) {
        cancelEditorMedia?.();
        cancelEditorMedia = null;
        activeDialog.remove();
        activeDialog = null;
        initialFocus?.focus();
        initialFocus = null;
        return true;
      }
      if (!menu.hidden) {
        closeMenu();
        el('3_34')?.focus();
        return true;
      }
      if (pinMode) {
        if (!pinBusy) setPinMode(false);
        return true;
      }
      if (showSearch) {
        showSearch = false;
        search.value = searchText = '';
        renderNotes(true);
        el('6_1')?.focus();
        return true;
      }
      return false;
    }

    function changeFilter(key) {
      notesFilter = key;
      renderNotes(true);
    }

    function setPinMode(enabled) {
      pinMode = enabled;
      notePins.clear();
      closeMenu();
      renderNotes(true);
    }

    async function confirmPins() {
      if (pinBusy || notePins.size === 0 || notePins.size > 3) return;
      const placement = api.settings.planetJoin;
      if (!placement) return api.notice('跨日期笔记的星球归属待确认。');
      pinBusy = true;
      refreshPinBar();
      const previous = state.planetPins;
      const next = { ...previous };
      for (const note of state.notes) {
        if (!notePins.has(note.id)) continue;
        const date = placement === 'today' ? api.today() : placement === 'viewed' ? planetDate : note.date || api.today();
        next[date] = [...new Set([...(next[date] || []), note.id])];
      }
      state.planetPins = next;
      try {
        await api.persist();
        setPinMode(false);
        api.notice('已加入 My Planet');
      } catch (_) {
        state.planetPins = previous;
        api.notice('保存失败，请重试。');
      } finally {
        pinBusy = false;
        refreshPinBar();
      }
    }

    function refreshPinBar() {
      pinBar.hidden = !pinMode;
      pinCount.textContent = '已选 ' + notePins.size + ' / 3';
      pinCancel.disabled = pinBusy;
      pinSave.disabled = pinBusy || notePins.size === 0;
    }

    function toggleNotePin(note, target) {
      if (pinBusy) return;
      if (notePins.has(note.id)) {
        notePins.delete(note.id);
      } else if (notePins.size < 3) {
        notePins.add(note.id);
      } else {
        api.notice('一次最多选择 3 条笔记。');
        return;
      }
      target.setAttribute('aria-pressed', String(notePins.has(note.id)));
      target.querySelector('.np-pin-check').textContent = notePins.has(note.id) ? '✓' : '';
      refreshPinBar();
    }

    const notesList = node('div', 'np-notes-list');
    notesList.setAttribute('aria-label', '按日期浏览笔记');
    notesScreen.append(notesList);

    const menu = node('div', 'np-note-menu');
    menu.hidden = true;
    menu.id = 'np-note-menu';
    menu.append(
      button('✨ 图文心情 Agent', '', () => { closeMenu(); api.openPhotoAgent?.(); }),
      button('修改个人资料', '', () => { closeMenu(); api.editProfile('me'); }),
      button('选择笔记加入 My Planet', '', () => setPinMode(true)),
      button('DeepSeek API Key', '', () => {
        closeMenu();
        api.native('configureAi').catch(error => api.notice(error.message));
      })
    );
    notesScreen.append(menu);
    act('3_34', '笔记菜单', () => {
      menu.hidden = !menu.hidden;
      el('3_34')?.setAttribute('aria-expanded', String(!menu.hidden));
      if (!menu.hidden) menu.querySelector('button')?.focus();
    });
    el('3_34')?.setAttribute('aria-controls', menu.id);
    el('3_34')?.setAttribute('aria-expanded', 'false');

    const search = node('input', 'np-note-search');
    search.type = 'search';
    search.placeholder = 'Search notes';
    search.setAttribute('aria-label', '搜寻笔记');
    search.hidden = true;
    search.addEventListener('input', () => { searchText = search.value; renderNotes(true); });
    search.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        showSearch = false;
        search.value = searchText = '';
        search.hidden = true;
        renderNotes(true);
        el('6_1')?.focus();
      } else if (event.key === 'Enter') {
        search.blur();
      }
    });
    notesScreen.append(search);

    const pinBar = node('div', 'np-note-pinbar');
    pinBar.hidden = true;
    const pinCount = node('span', 'np-pin-count');
    pinCount.setAttribute('aria-live', 'polite');
    const pinCancel = button('取消', 'np-secondary-button', () => setPinMode(false));
    const pinSave = button('加入 My Planet', 'np-primary-button', confirmPins);
    pinBar.append(pinCount, pinCancel, pinSave);
    notesScreen.append(pinBar);

    act('6_1', '搜寻笔记', () => {
      showSearch = true;
      search.hidden = false;
      search.focus();
    });
    for (const [id, label, key] of [['3_42', '全部笔记', 'all'], ['3_44', '待办', 'todo'], ['3_46', '图片', 'photo']]) {
      act(id, label, () => changeFilter(key));
    }
    act('28_11', 'Go-My planet', () => api.go('planet'));
    act('3_146', 'New note', () => api.openCamera());
    act('3_151', '录音', () => api.openRecord());

    function notesCard(note) {
      const selected = notePins.has(note.id);
      const mood = moodOf(note.moods?.[0]);
      const card = button('', 'np-note-card' + (pinMode ? ' np-pin-choice' : ''), () => {
        if (pinMode) toggleNotePin(note, card);
        else editNote(note);
      });
      card.setAttribute('aria-label', (pinMode ? '选择' : '编辑') + '笔记 ' + noteTitle(note));
      if (pinMode) card.setAttribute('aria-pressed', String(selected));
      if (mood) {
        card.style.setProperty('--note-tint', mood.bg);
        card.style.setProperty('--note-ink', mood.color);
      }
      if (note.images?.[0]?.url) {
        card.append(imageFor(note.images[0], 'np-note-card-image', noteTitle(note)));
      }
      card.append(node('strong', 'np-note-card-title', noteTitle(note)));
      if (note.text) card.append(node('span', 'np-note-card-text', note.evaluation || note.text));
      if (note.moods?.length || note.moodTags?.length) {
        const moods = node('span', 'np-note-card-moods');
        (note.moods || []).forEach(moodKey => moods.append(moodPill(moodKey)));
        (note.moodTags || []).forEach(tag => moods.append(node('span', 'np-tag-pill', '#' + tag)));
        card.append(moods);
      }
      if (note.files?.length) card.append(node('span', 'np-note-attachment-count', note.files.length + ' 个附件'));
      if (pinMode) card.append(node('span', 'np-pin-check', selected ? '✓' : ''));
      return card;
    }

    function renderNotes(resetScroll) {
      const startScroll = resetScroll ? 0 : notesList.scrollTop;
      notesScreen.classList.toggle('np-notes-picking', pinMode);
      notesList.replaceChildren();
      refreshPinBar();
      search.hidden = !showSearch;
      for (const [id, key] of [['3_42', 'all'], ['3_44', 'todo'], ['3_46', 'photo']]) {
        el(id)?.setAttribute('aria-pressed', String(notesFilter === key));
      }
      const term = searchText.trim().toLowerCase();
      const groups = new Map();
      for (const note of state.notes) {
        if (notesFilter === 'todo' && !['todo', 'task'].includes(note.kind)) continue;
        if (notesFilter === 'photo' && !note.images?.length) continue;
        const date = note.date || api.today();
        const moodLabels = (note.moods || []).map(key => moodOf(key)?.label || '');
        const haystack = [
          note.title, note.text, note.userText, note.evaluation,
          ...(note.suggestions || []), ...(note.moodTags || []),
          date, textDate(date), ...(note.moods || []), ...moodLabels,
        ].join(' ').toLowerCase();
        if (term && !haystack.includes(term)) continue;
        if (!groups.has(date)) groups.set(date, []);
        groups.get(date).push(note);
      }
      for (const date of [...groups.keys()].sort()) {
        const group = node('section', 'np-note-date-group');
        group.append(node('h2', 'np-notes-date', textDate(date)));
        const grid = node('div', 'np-notes-cards');
        for (const note of groups.get(date)) grid.append(notesCard(note));
        group.append(grid);
        notesList.append(group);
      }
      if (!groups.size) notesList.append(node('p', 'np-empty-notes', term ? '没有找到匹配的笔记。' : '这里还没有笔记。'));
      notesList.scrollTop = startScroll;
    }

    function field(label, control) {
      const item = node('label', 'np-note-field');
      item.append(node('span', '', label), control);
      return item;
    }

    function editorSection(title) {
      const area = node('section', 'np-note-editor-section');
      area.append(node('h3', '', title));
      return area;
    }

    function editNote(note) {
      if (activeDialog) closeNotesOverlay();
      initialFocus = document.activeElement;
      const overlay = node('div', 'np-note-overlay');
      const panel = node('form', 'np-note-editor');
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'true');
      panel.setAttribute('aria-label', '编辑事件笔记');
      const heading = node('div', 'np-note-editor-heading');
      const back = button('‹', 'np-note-editor-back', closeNotesOverlay);
      back.setAttribute('aria-label', '返回 02-your-notes');
      heading.append(back, node('h2', '', '事件笔记'));

      const title = node('input');
      title.type = 'text';
      title.value = note.title || '';
      const text = node('textarea');
      text.value = note.text || '';
      text.rows = 4;
      const moods = [...(note.moods || [])].slice(0, 3);
      const images = [...(note.images || [])].slice(0, 5);
      const files = [...(note.files || [])];
      let moodReason = note.moodReason || '';
      let description = note.description || '';
      const moodArea = editorSection('情绪与自动心情 Tag');
      const moodButtons = node('div', 'np-note-mood-options');
      const moodTagsInput = node('input');
      moodTagsInput.type = 'text';
      moodTagsInput.value = (note.moodTags || []).join('、');
      moodTagsInput.placeholder = '例如：治愈、松弛感、小确幸';
      moodTagsInput.maxLength = 60;
      const moodReasonLine = node('p', 'np-agent-reason', moodReason);
      moodReasonLine.hidden = !moodReason;
      moodArea.append(moodButtons, field('细粒度心情 Tag（顿号或逗号分隔）', moodTagsInput), moodReasonLine);

      function renderMoods() {
        moodButtons.replaceChildren();
        for (const key of moodKeys) {
          const pill = moodPill(key, () => {
            const current = moods.findIndex(value => moodOf(value)?.key === key);
            if (current >= 0) moods.splice(current, 1);
            else if (moods.length >= 3) {
              api.notice('一张卡片最多添加 3 个情绪标签。');
              return;
            } else moods.push(key);
            renderMoods();
          });
          pill.setAttribute('aria-pressed', String(moods.some(value => moodOf(value)?.key === key)));
          moodButtons.append(pill);
        }
      }

      const imageArea = editorSection('图片（图库上传 / 当页拍照）');
      const imageGrid = node('div', 'np-editor-images');
      const imageActions = node('div', 'np-note-mood-options');
      const addImage = button('🖼 图库上传', 'np-secondary-button');
      const snapImage = button('📷 当页拍照', 'np-secondary-button');
      imageActions.append(addImage, snapImage);
      const editorCamBox = node('div', 'np-editor-camera');
      editorCamBox.hidden = true;
      const editorVideo = node('video', 'np-editor-camera-video');
      editorVideo.autoplay = true;
      editorVideo.playsInline = true;
      editorVideo.muted = true;
      const editorCamControls = node('div', 'np-editor-camera-controls');
      const editorCamCancel = button('取消', 'np-secondary-button');
      const editorCamFlip = button('翻转', 'np-secondary-button');
      const editorCamCapture = button('拍照保存', 'np-primary-button');
      editorCamControls.append(editorCamCancel, editorCamFlip, editorCamCapture);
      editorCamBox.append(editorVideo, editorCamControls);
      imageArea.append(imageGrid, editorCamBox, imageActions);

      let editorCamStream = null;
      let editorCamToken = 0;
      let editorFacing = 'environment';
      function stopEditorCamera() {
        editorCamToken++;
        editorCamBox.hidden = true;
        editorCamStream?.getTracks().forEach(track => track.stop());
        editorCamStream = null;
        editorVideo.srcObject = null;
      }

      function renderImages() {
        imageGrid.replaceChildren();
        for (const [index, image] of images.entries()) {
          const tile = node('div', 'np-editor-image-tile');
          const remove = button('×', 'np-tile-remove', () => {
            images.splice(index, 1);
            renderImages();
          });
          remove.setAttribute('aria-label', '移除第 ' + (index + 1) + ' 张图片');
          tile.append(imageFor(image, '', '图片 ' + (index + 1)), remove);
          imageGrid.append(tile);
        }
        const full = images.length >= 5;
        addImage.disabled = full;
        snapImage.disabled = full;
        addImage.textContent = '🖼 图库上传（' + images.length + '/5）';
      }

      const agentArea = editorSection('DeepSeek 图文心情 Agent');
      const evaluationInput = node('textarea');
      evaluationInput.value = note.evaluation || '';
      evaluationInput.rows = 3;
      evaluationInput.placeholder = '点击下方按钮，Agent 会结合照片与文字给出评价…';
      const suggestionsInput = node('textarea');
      suggestionsInput.value = (note.suggestions || []).join('\n');
      suggestionsInput.rows = 3;
      suggestionsInput.placeholder = '每行一条 Agent 建议…';
      const runAgentBtn = button('✨ AI 分析照片、心情与建议', 'np-primary-button');
      agentArea.append(
        runAgentBtn,
        field('Agent 评价', evaluationInput),
        field('Agent 建议（每行一条）', suggestionsInput)
      );

      const fileArea = editorSection('文件与语音');
      const fileList = node('div', 'np-editor-files');
      const fileActions = node('div', 'np-note-mood-options');
      const addFile = button('添加文件', 'np-secondary-button');
      const addAudio = button('添加音频', 'np-secondary-button');
      const dictate = button('语音输入', 'np-secondary-button');
      const voiceNote = button('录制语音附件', 'np-secondary-button');
      fileActions.append(addFile, addAudio, dictate, voiceNote);
      fileArea.append(fileList, fileActions);
      let picking = false;
      let cameraBusy = false;
      let analyzing = false;

      function renderFiles() {
        fileList.replaceChildren();
        for (const [index, file] of files.entries()) {
          const item = node('div', 'np-attachment-line');
          const source = sourceURL(file.url);
          if (file.mime?.startsWith('audio/') && source) {
            const audio = node('audio');
            audio.controls = true;
            audio.preload = 'none';
            audio.src = source;
            item.append(audio);
          } else {
            item.append(node('span', '', file.name || '文件'));
          }
          const remove = button('移除', 'np-secondary-button', () => {
            files.splice(index, 1);
            renderFiles();
          });
          item.append(remove);
          fileList.append(item);
        }
      }

      async function pick(kind, control) {
        if (picking) {
          api.notice('正在打开文件选择器，请稍候。');
          return;
        }
        const remaining = 5 - images.length;
        if (kind === 'image' && remaining <= 0) {
          api.notice('最多只能添加 5 张图片。');
          return;
        }
        if (kind === 'image') stopEditorCamera();
        picking = true;
        control.disabled = true;
        try {
          const selected = await api.native('pick', { kind, multiple: kind === 'image', limit: kind === 'image' ? remaining : 1 });
          if (activeDialog !== overlay || !Array.isArray(selected)) return;
          if (kind === 'image') {
            images.push(...selected.slice(0, remaining));
            if (selected.length) api.notice('已添加 ' + Math.min(selected.length, remaining) + ' 张图片');
          } else {
            files.push(...selected);
          }
          renderImages();
          renderFiles();
        } catch (error) {
          if (activeDialog === overlay) api.notice(error?.message || '无法添加附件。');
        } finally {
          picking = false;
          if (kind !== 'image' || images.length < 5) control.disabled = false;
        }
      }
      async function startEditorCamera() {
        if (cameraBusy || images.length >= 5) return;
        api.stopCameras?.();
        stopEditorCamera();
        const token = ++editorCamToken;
        editorCamBox.hidden = false;
        editorCamBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        try {
          if (!navigator.mediaDevices?.getUserMedia) throw new Error('设备不支持网页取景');
          const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: editorFacing } }, audio: false });
          if (activeDialog !== overlay || token !== editorCamToken) {
            stream.getTracks().forEach(track => track.stop());
            return;
          }
          editorCamStream = stream;
          editorVideo.srcObject = stream;
          await editorVideo.play();
        } catch (_) {
          if (token === editorCamToken) {
            stopEditorCamera();
            if (activeDialog === overlay) api.notice('当前页相机暂不可用，请检查相机权限或改用“图库上传”。');
          }
        }
      }
      addImage.addEventListener('click', () => pick('image', addImage));
      snapImage.addEventListener('click', () => startEditorCamera());
      editorCamCancel.addEventListener('click', stopEditorCamera);
      editorCamFlip.addEventListener('click', () => {
        editorFacing = editorFacing === 'environment' ? 'user' : 'environment';
        void startEditorCamera();
      });
      editorCamCapture.addEventListener('click', async () => {
        if (cameraBusy || images.length >= 5 || !api.captureVideoFrame) return;
        cameraBusy = true;
        editorCamCapture.disabled = true;
        try {
          const file = await api.captureVideoFrame(editorVideo);
          stopEditorCamera();
          if (activeDialog === overlay && file?.url) {
            images.push(file);
            renderImages();
            api.notice('照片已添加到当前笔记');
          }
        } catch (error) {
          if (activeDialog === overlay) api.notice(error?.message || '拍照失败，请重试。');
        } finally {
          cameraBusy = false;
          editorCamCapture.disabled = false;
        }
      });
      runAgentBtn.addEventListener('click', async () => {
        if (analyzing || !api.analyzePhotoData) return;
        if (!images.length || !images[0]?.url) {
          api.notice('请先拍照或从图库上传一张图片。');
          return;
        }
        analyzing = true;
        runAgentBtn.disabled = true;
        runAgentBtn.textContent = '✨ DeepSeek 分析中…';
        try {
          const result = await api.analyzePhotoData(images[0].url, text.value);
          if (activeDialog !== overlay) return;
          if (!title.value.trim() || title.value.trim() === '照片' || title.value.trim() === '照片心情记录') {
            title.value = result.title;
          }
          moods.splice(0, moods.length, ...result.moods.slice(0, 3));
          moodTagsInput.value = (result.moodTags || []).join('、');
          moodReason = result.moodReason || '';
          description = result.description || '';
          moodReasonLine.textContent = moodReason;
          moodReasonLine.hidden = !moodReason;
          evaluationInput.value = result.evaluation || '';
          suggestionsInput.value = (result.suggestions || []).join('\n');
          renderMoods();
          api.notice('已完成图文分析并自动打上心情标签');
        } catch (error) {
          if (activeDialog === overlay) {
            const msg = error?.message || '图文分析失败，请重试。';
            if (error?.needsKey || msg.includes('API Key') || msg.includes('密钥')) {
              const configured = await api.native('configureAi').catch(() => false);
              if (configured && activeDialog === overlay) {
                analyzing = false;
                runAgentBtn.disabled = false;
                runAgentBtn.textContent = '✨ AI 分析照片、心情与建议';
                runAgentBtn.click();
                return;
              }
            }
            api.notice(msg);
          }
        } finally {
          analyzing = false;
          runAgentBtn.disabled = false;
          runAgentBtn.textContent = '✨ AI 分析照片、心情与建议';
        }
      });
      addFile.addEventListener('click', () => pick('file', addFile));
      addAudio.addEventListener('click', () => pick('audio', addAudio));
      let speaking = false;
      let recordingVoice = false;
      let voiceStart = false;
      voiceNote.addEventListener('click', async () => {
        if (recordingVoice) {
          voiceNote.disabled = true;
          try {
            const audio = await api.native('stopVoiceNote', {});
            if (activeDialog === overlay && audio?.url) {
              files.push(audio);
              renderFiles();
            }
          } catch (error) {
            if (activeDialog === overlay) api.notice(error?.message || '无法保存录音。');
          } finally {
            recordingVoice = false;
            voiceNote.textContent = '录制语音附件';
            voiceNote.disabled = false;
          }
          return;
        }
        if (speaking || voiceStart) {
          api.notice('已有语音操作正在进行。');
          return;
        }
        voiceStart = true;
        voiceNote.disabled = true;
        try {
          await api.native('startVoiceNote', {});
          if (activeDialog !== overlay) {
            await api.native('cancelVoiceNote', {});
            return;
          }
          recordingVoice = true;
          voiceNote.textContent = '结束录音';
        } catch (error) {
          if (activeDialog === overlay) api.notice(error?.message || '无法开始录音。');
        } finally {
          voiceStart = false;
          voiceNote.disabled = false;
        }
      });

      cancelEditorMedia = () => {
        stopEditorCamera();
        if (speaking) api.native('cancelSpeech', {}).catch(() => {});
        if (recordingVoice && !voiceStart) api.native('cancelVoiceNote', {}).catch(() => {});
      };
      dictate.addEventListener('click', async () => {
        if (speaking) {
          await api.native('stopSpeech', {}).catch(() => {});
          return;
        }
        if (recordingVoice || voiceStart) {
          api.notice('请先结束语音附件录制。');
          return;
        }
        speaking = true;
        dictate.textContent = '结束语音输入';
        try {
          const result = await api.native('speech', {});
          if (activeDialog === overlay && typeof result === 'string' && result.trim()) {
            text.value += (text.value ? '\n' : '') + result.trim();
          }
        } catch (error) {
          if (activeDialog === overlay) api.notice(error?.message || '未识别到语音。');
        } finally {
          speaking = false;
          dictate.textContent = '语音输入';
        }
      });

      const footer = node('div', 'np-note-editor-footer');
      const save = node('button', 'np-primary-button', '保存');
      save.type = 'submit';
      footer.append(button('取消', 'np-secondary-button', closeNotesOverlay), save);
      panel.append(heading, field('标题', title), field('文案 / 语音补充', text), moodArea, imageArea, agentArea, fileArea, footer);
      overlay.append(panel);
      panel.addEventListener('submit', async event => {
        event.preventDefault();
        if (save.disabled) return;
        if (recordingVoice) {
          api.notice('请先点击“结束录音”再保存。');
          return;
        }
        if (picking || cameraBusy || analyzing || speaking || voiceStart) {
          api.notice('请等待当前操作完成后再保存。');
          return;
        }
        const index = state.notes.findIndex(item => item.id === note.id);
        if (index < 0) return;
        const previous = state.notes[index];
        const parsedTags = [...new Set(moodTagsInput.value.split(/[,，、\s]+/).map(item => item.replace(/^#+/, '').trim()).filter(Boolean))].slice(0, 3);
        const parsedSuggestions = suggestionsInput.value.split(/\r?\n/).map(item => item.replace(/^[•·\-*]\s*/, '').trim()).filter(Boolean).slice(0, 5);
        const evalText = evaluationInput.value.trim();
        const bodyText = text.value.trim() || (api.formatPhotoNoteText
          ? api.formatPhotoNoteText({ userText: '', description, evaluation: evalText, suggestions: parsedSuggestions })
          : evalText);
        const updated = {
          ...previous,
          title: title.value.trim(),
          text: bodyText,
          moods: [...moods],
          moodTags: parsedTags,
          evaluation: evalText,
          suggestions: parsedSuggestions,
          moodReason,
          description,
          images,
          files,
        };
        save.disabled = true;
        state.notes[index] = updated;
        try {
          await api.persist();
          if (activeDialog === overlay) closeNotesOverlay();
          renderNotes();
          api.notice('已保存笔记');
        } catch (_) {
          state.notes[index] = previous;
          api.notice('保存失败，请重试。');
        } finally {
          save.disabled = false;
        }
      });
      overlay.addEventListener('keydown', event => {
        if (event.key === 'Escape') closeNotesOverlay();
      });
      activeDialog = overlay;
      notesScreen.append(overlay);
      renderMoods();
      renderImages();
      renderFiles();
      back.focus();
    }


    const planetDayButtons = node('div', 'np-planet-days');
    const previousDay = button('‹', '', () => changePlanetDay(-1));
    const nextDay = button('›', '', () => changePlanetDay(1));
    previousDay.setAttribute('aria-label', '前一天的星球');
    nextDay.setAttribute('aria-label', '后一天的星球');
    planetDayButtons.append(previousDay, nextDay);
    orbit.append(planetDayButtons);
    orbit.tabIndex = 0;
    orbit.setAttribute('aria-label', '每日星球，可左右滑动切换日期');
    orbit.addEventListener('keydown', event => {
      if (event.target !== orbit || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      changePlanetDay(event.key === 'ArrowLeft' ? -1 : 1);
    });

    const planetGlows = node('div', 'np-planet-glows');
    const planetExtra = node('div', 'np-planet-extra');
    orbit.append(planetGlows);
    planetScreen.append(planetExtra);
    const planetHelp = node('p', 'np-planet-hint');
    planetHelp.setAttribute('aria-live', 'polite');
    planetScreen.append(planetHelp);
    const planetSelection = button('退出多选', 'np-secondary-button np-planet-selection', () => {
      glowMode = false;
      selectedGlow.clear();
      renderPlanet();
    });
    planetSelection.hidden = true;
    planetScreen.append(planetSelection);

    function notesForPlanet() {
      const ids = state.planetPins?.[planetDate] || [];
      return ids.map(id => state.notes.find(note => note.id === id)).filter(Boolean);
    }

    function selectedNotes() {
      return notesForPlanet().filter(note => selectedGlow.has(note.id));
    }

    function changePlanetDay(direction) {
      planetDate = shiftDate(planetDate, direction);
      glowMode = false;
      selectedGlow.clear();
      renderPlanet();
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        planetGlows.animate(
          [{ transform: 'translateX(' + (direction > 0 ? 38 : -38) + 'px)', opacity: 0 }, { transform: 'none', opacity: 1 }],
          { duration: 180, easing: 'ease-out' }
        );
      }
    }

    let swipe = null;
    orbit.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.target.closest('.np-planet-days')) return;
      swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
    });
    orbit.addEventListener('pointerup', event => {
      if (swipe?.id !== event.pointerId) return;
      const horizontal = event.clientX - swipe.x;
      const vertical = event.clientY - swipe.y;
      swipe = null;
      if (Math.abs(horizontal) < 45 || Math.abs(horizontal) < Math.abs(vertical) * 1.25) return;
      changePlanetDay(horizontal < 0 ? 1 : -1);
    });
    orbit.addEventListener('pointercancel', () => { swipe = null; });

    function toggleGlow(note) {
      glowMode = true;
      if (selectedGlow.has(note.id)) selectedGlow.delete(note.id);
      else selectedGlow.add(note.id);
      updateGlowState();
    }

    function updateGlowState() {
      for (const item of planetScreen.querySelectorAll('[data-glow-note]')) {
        item.setAttribute('aria-pressed', String(selectedGlow.has(item.dataset.glowNote)));
      }
      planetSelection.hidden = !glowMode;
      planetHelp.textContent = glowMode
        ? '已选择 ' + selectedGlow.size + ' 条'
        : notesForPlanet().length ? '长按 Glow 选择事件' : '可从 My Notes 选择笔记加入星球。';
    }

    function glowButton(note, index) {
      const glow = button('', 'np-planet-glow');
      glow.dataset.glowNote = note.id;
      glow.setAttribute('aria-label', noteTitle(note) + '，长按选择');
      glow.setAttribute('aria-pressed', String(selectedGlow.has(note.id)));
      const mood = moodOf(note.moods?.[0]) || moodOf('calm');
      glow.style.setProperty('--glow-tone', mood.bg);
      glow.style.setProperty('--glow-ink', mood.color);
      glow.style.setProperty('--glow-halo', 'url("' + new URL('image/' + halos[mood.key], document.baseURI).href + '")');
      if (index < orbitPositions.length) {
        const [left, top] = orbitPositions[index];
        glow.style.setProperty('--glow-left', left + '%');
        glow.style.setProperty('--glow-top', top + '%');
      }
      const icon = node('span', 'np-glow-icon');
      icon.setAttribute('aria-hidden', 'true');
      if (mood.icon) {
        const image = node('img');
        image.alt = '';
        image.src = mood.icon;
        icon.append(image);
      }
      glow.append(icon, node('span', 'np-glow-title', noteTitle(note)));
      let timer = null;
      let held = false;
      let origin = null;
      function clearTimer() {
        if (timer !== null) window.clearTimeout(timer);
        timer = null;
      }
      glow.addEventListener('pointerdown', event => {
        if (!event.isPrimary) return;
        held = false;
        origin = [event.clientX, event.clientY];
        clearTimer();
        timer = window.setTimeout(() => {
          held = true;
          toggleGlow(note);
        }, 430);
      });
      glow.addEventListener('pointermove', event => {
        if (origin && Math.hypot(event.clientX - origin[0], event.clientY - origin[1]) > 12) clearTimer();
      });
      for (const event of ['pointerup', 'pointercancel', 'pointerleave']) glow.addEventListener(event, clearTimer);
      glow.addEventListener('contextmenu', event => event.preventDefault());
      glow.addEventListener('click', event => {
        if (held) {
          held = false;
          return;
        }
        if (glowMode || event.detail === 0) toggleGlow(note);
        else api.notice(noteTitle(note) + ' · 长按可选择');
      });
      return glow;
    }

    function renderPlanet() {
      el('18_156').textContent = textDate(planetDate);
      const current = notesForPlanet();
      for (const selected of selectedGlow) {
        if (!current.some(note => note.id === selected)) selectedGlow.delete(selected);
      }
      const images = current.reduce((sum, note) => sum + (note.images?.length || 0), 0);
      el('3_222').textContent = current.length ? current.length + ' 条笔记 · ' + images + ' 张图片' : '暂无加入的笔记';
      planetGlows.replaceChildren();
      planetExtra.replaceChildren();
      for (const [index, note] of current.entries()) {
        (index < orbitPositions.length ? planetGlows : planetExtra).append(glowButton(note, index));
      }
      planetExtra.hidden = current.length <= orbitPositions.length;
      updateGlowState();
    }

    function enterIntent(route) {
      if (!selectedNotes().length) {
        api.notice('请先长按 Glow 选择至少一个事件。');
        return;
      }
      api.go(route);
    }

    act('3_182', '返回 00-The agent', () => api.go('home', 'back'));
    act('28_17', 'My Notes', () => api.go('notes'));
    act('18_11', 'Create', () => enterIntent('create'));
    act('18_15', 'Need help', () => enterIntent('help'));

    return { renderNotes, renderPlanet, selectedNotes, closeNotesOverlay, currentPlanetDate: () => planetDate };
  };
})();






