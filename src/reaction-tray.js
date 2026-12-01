// 隨筆花園：隨筆反應按鈕與長按浮動托盤深模組（短按愛心／長按 320ms 滑選／樂觀更新回滾）

const LONG_PRESS_MS = 320;
const MOVE_CANCEL_PX = 10;
const SLIDE_THRESHOLD_PX = 8;

export function createReactionTray({
  rootEl,
  trayEl,
  reactions = [],
  getCurrentUserId,
  resolveEssayById,
  onSetReaction,
  onError,
  renderIcon
}) {
  const reactionList = Array.isArray(reactions) ? reactions : [];
  const reactionMap = Object.fromEntries(reactionList.map((r) => [r.id, r]));

  let press = null; // { btnEl, essay, pointerId, startX, startY, timer, cancelled, trayOpened }
  let tray = null;  // { btnEl, essay, hoveredId }
  let suppressEssayId = null;
  let suppressTimer = null;
  let bindController = null;

  const getSummary = (essay, uid) => {
    const map = essay?.reactions || {};
    const entries = Object.entries(map).filter(([, rid]) => reactionMap[rid]);
    const myReaction = map[uid] && reactionMap[map[uid]] ? map[uid] : null;
    const totalCount = entries.length;
    const displayReaction = myReaction || (entries[0]?.[1] || null);
    return { myReaction, totalCount, displayReaction };
  };

  const renderBtnInner = (essay, uid) => {
    const { myReaction, totalCount, displayReaction } = getSummary(essay, uid);
    if (!displayReaction) {
      return `<span class="text-[#786b5e]/60 inline-flex items-center">${renderIcon('heart', 'w-5 h-5')}</span>`;
    }
    const r = reactionMap[displayReaction];
    const colorStyle = myReaction ? `color:${r.color}` : `color:${r.color};opacity:0.75`;
    return `<span class="inline-flex items-center gap-0.5" style="${colorStyle}">${renderIcon(r.iconName, 'w-5 h-5')}<span class="text-xs font-bold leading-none">${totalCount}</span></span>`;
  };

  const getAriaLabel = (essay, uid) => {
    const { totalCount, displayReaction } = getSummary(essay, uid);
    return displayReaction
      ? `${reactionMap[displayReaction].label}，共 ${totalCount} 個反應（短按切換，長按選擇其他表情）`
      : '喜歡（短按點愛心，長按選擇其他表情）';
  };

  const updateBtnUI = (btnEl, essay, uid, animate = false) => {
    const { myReaction } = getSummary(essay, uid);
    btnEl.innerHTML = renderBtnInner(essay, uid);
    btnEl.dataset.activeReaction = myReaction || '';
    btnEl.setAttribute('aria-label', getAriaLabel(essay, uid));
    if (animate) {
      btnEl.classList.remove('react-pop');
      void btnEl.offsetWidth;
      btnEl.classList.add('react-pop');
    }
  };

  const setLocalEssayReaction = (essay, uid, reactionId) => {
    if (!essay.reactions || typeof essay.reactions !== 'object') {
      essay.reactions = {};
    }
    if (!reactionId) delete essay.reactions[uid];
    else essay.reactions[uid] = reactionId;
  };

  const applyEssayReaction = (essay, reactionId, sourceBtnEl = null) => {
    const uid = getCurrentUserId();
    const syncBtns = (animate) => {
      document.querySelectorAll(`[data-react-btn="${essay.id}"]`).forEach((b) => {
        const shouldAnimate = animate && b.dataset.trayAlign !== 'left' && (!sourceBtnEl || b === sourceBtnEl);
        updateBtnUI(b, essay, uid, shouldAnimate);
      });
    };

    const prevReactionsRef = essay.reactions;
    const prevReactionsCopy = prevReactionsRef ? { ...prevReactionsRef } : {};

    let res;
    try {
      res = onSetReaction(essay, reactionId, uid);
    } catch (err) {
      if (onError) onError(err?.message || '無法設定反應');
      return;
    }

    if (res && typeof res.then === 'function') {
      if (essay.reactions === prevReactionsRef && (essay.reactions?.[uid] || null) !== (reactionId || null)) {
        essay.reactions = { ...prevReactionsCopy };
        setLocalEssayReaction(essay, uid, reactionId);
      }
      syncBtns(true);
      res.then((finalReaction) => {
        setLocalEssayReaction(essay, uid, finalReaction ?? null);
        syncBtns(false);
      }).catch((err) => {
        if (essay.reactions !== prevReactionsRef) {
          essay.reactions = prevReactionsCopy;
        }
        syncBtns(false);
        if (onError) onError(err?.message || '無法更新反應');
      });
    } else {
      setLocalEssayReaction(essay, uid, res ?? null);
      syncBtns(true);
    }
  };

  const setTrayHoveredOption = (optId) => {
    if (!trayEl || !tray) return;
    tray.hoveredId = optId || null;
    trayEl.querySelectorAll('[data-reaction-opt]').forEach((opt) => {
      opt.dataset.hovered = String(opt.dataset.reactionOpt === optId);
    });
  };

  const open = (btnEl, essay) => {
    if (!trayEl) return;

    const isLeft = btnEl.dataset.trayAlign === 'left';
    const cardEl = isLeft ? null : btnEl.closest('.essay-card');

    // 編輯／閱讀彈窗 (left): 36x36，[love..sparkle]；卡片 (right): 27x27，[sparkle..love]
    // 顯式 inline width/height 確保首次開啟同步量測不受 Tailwind Play CDN 非同步 CSS 注入延遲影響
    const ordered = isLeft ? [...reactionList].reverse() : reactionList;
    const optPx = isLeft ? 36 : 27;
    const iconPx = isLeft ? 24 : 18;
    const optSizeCls = isLeft ? 'w-[36px] h-[36px]' : 'w-[27px] h-[27px]';
    const iconCls = isLeft ? 'w-6 h-6' : 'w-[18px] h-[18px]';
    const labelCls = isLeft ? 'text-xs -top-7' : 'text-[10px] -top-6';

    const cardRectW = cardEl ? cardEl.getBoundingClientRect().width : 0;
    const trayWidth = isLeft ? 236 : (cardRectW > 0 ? Math.max(150, Math.round(cardRectW)) : 160);
    trayEl.style.width = `${trayWidth}px`;
    trayEl.dataset.trayAlign = isLeft ? 'left' : 'right';

    trayEl.innerHTML = ordered.map((r) => `
      <button type="button" role="menuitem" data-reaction-opt="${r.id}" data-hovered="false" aria-label="${r.label}"
        class="reaction-opt relative ${optSizeCls} rounded-full flex items-center justify-center shrink-0 focus:outline-none"
        style="width:${optPx}px;height:${optPx}px;background:${r.bg};color:${r.color}">
        <span data-opt-label class="pointer-events-none absolute ${labelCls} left-1/2 px-1.5 py-0.5 rounded-full bg-[#1d4237] text-[#fffdf8] font-bold whitespace-nowrap shadow-sm">${r.label}</span>
        ${renderIcon(r.iconName, iconCls, `width:${iconPx}px;height:${iconPx}px`)}
      </button>
    `).join('');

    trayEl.classList.remove('hidden', 'reaction-tray-in');

    const btnRect = btnEl.getBoundingClientRect();
    const targetIcon = btnEl.querySelector('svg') || btnEl;
    const targetRect = targetIcon.getBoundingClientRect();
    const targetCenterX = Number.isFinite(targetRect.left) && targetRect.width > 0
      ? targetRect.left + targetRect.width / 2
      : (Number(btnRect.left) || 0) + (Number(btnRect.width) || 0) / 2;

    const loveOpt = trayEl.querySelector('[data-reaction-opt="love"]');
    const measuredLoveCenter = loveOpt && loveOpt.offsetWidth > 0
      ? loveOpt.offsetLeft + loveOpt.offsetWidth / 2
      : NaN;
    const loveCenterOffset = Number.isFinite(measuredLoveCenter)
      ? measuredLoveCenter
      : (isLeft ? 24 : Math.max(16, trayWidth - 20));

    const winW = window.innerWidth || trayWidth + 16;
    const rawLeft = targetCenterX - loveCenterOffset;
    const left = Math.max(8, Math.min(winW - trayWidth - 8, Number.isFinite(rawLeft) ? rawLeft : 8));
    const trayHeight = trayEl.offsetHeight > 0 ? trayEl.offsetHeight : (isLeft ? 52 : 38);
    const rawTop = (Number(btnRect.top) || 0) - trayHeight - 8;
    const top = Math.max(36, Number.isFinite(rawTop) ? rawTop : 36);
    trayEl.style.left = `${left.toFixed(1)}px`;
    trayEl.style.top = `${top.toFixed(1)}px`;

    void trayEl.offsetWidth;
    trayEl.classList.add('reaction-tray-in');

    tray = { btnEl, essay, hoveredId: null };
    setTrayHoveredOption('love');
  };

  const close = () => {
    if (trayEl) trayEl.classList.add('hidden');
    tray = null;
  };

  const isOpen = () => Boolean(tray);

  const syncConnected = () => {
    if (tray && !tray.btnEl.isConnected) close();
  };

  const bind = () => {
    if (!rootEl) return;
    if (bindController) bindController.abort();
    bindController = new AbortController();
    const { signal } = bindController;

    const clearClickSuppression = () => {
      suppressEssayId = null;
      clearTimeout(suppressTimer);
    };
    const armClickSuppression = (essayId) => {
      suppressEssayId = essayId;
      clearTimeout(suppressTimer);
      suppressTimer = setTimeout(() => { suppressEssayId = null; }, 80);
    };

    rootEl.addEventListener('pointerdown', clearClickSuppression, { capture: true, signal });

    rootEl.addEventListener('click', (e) => {
      if (!suppressEssayId) return;
      const hitCard = e.target.closest(`.essay-card[data-essay-id="${suppressEssayId}"]`);
      const hitBtn = e.target.closest(`[data-react-btn="${suppressEssayId}"]`);
      if (hitCard || hitBtn) {
        clearClickSuppression();
        e.stopPropagation();
        e.preventDefault();
      }
    }, { capture: true, signal });

    rootEl.addEventListener('pointerdown', (e) => {
      const btnEl = e.target.closest('[data-react-btn]');
      if (btnEl) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const essay = resolveEssayById(btnEl.dataset.reactBtn);
        if (!essay) return;
        e.preventDefault();
        if (press) {
          clearTimeout(press.timer);
          press = null;
        }
        if (tray) {
          const sameBtn = tray.btnEl === btnEl;
          close();
          if (sameBtn) {
            armClickSuppression(essay.id);
            return;
          }
        }
        const nextPress = {
          btnEl,
          essay,
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          timer: null,
          cancelled: false,
          trayOpened: false
        };
        nextPress.timer = setTimeout(() => {
          if (press !== nextPress || nextPress.cancelled) return;
          nextPress.trayOpened = true;
          navigator.vibrate?.(12);
          open(btnEl, essay);
        }, LONG_PRESS_MS);
        press = nextPress;
        return;
      }

      if (tray && !press && !e.target.closest('#reaction-tray')) {
        close();
      }
    }, { signal });

    rootEl.addEventListener('click', (e) => {
      const optEl = e.target.closest('[data-reaction-opt]');
      if (optEl && tray) {
        e.stopPropagation();
        applyEssayReaction(tray.essay, optEl.dataset.reactionOpt, tray.btnEl);
        close();
        return;
      }

      const btnEl = e.target.closest('[data-react-btn]');
      if (btnEl) {
        e.stopPropagation();
        if (e.detail === 0) {
          const essay = resolveEssayById(btnEl.dataset.reactBtn);
          if (essay) {
            const uid = getCurrentUserId();
            const cur = essay.reactions?.[uid] || null;
            applyEssayReaction(essay, cur ? null : 'love', btnEl);
          }
          close();
        }
      }
    }, { signal });

    rootEl.addEventListener('contextmenu', (e) => {
      if (e.target.closest('[data-react-btn]')) e.preventDefault();
    }, { signal });

    rootEl.addEventListener('scroll', () => {
      if (tray) close();
    }, { capture: true, passive: true, signal });

    window.addEventListener('pointermove', (e) => {
      if (!press || e.pointerId !== press.pointerId) return;
      const dist = Math.hypot(e.clientX - press.startX, e.clientY - press.startY);

      if (!press.trayOpened) {
        if (dist > MOVE_CANCEL_PX) {
          clearTimeout(press.timer);
          press.cancelled = true;
        }
        return;
      }

      if (dist < SLIDE_THRESHOLD_PX) return;
      if (!trayEl || trayEl.classList.contains('hidden')) return;

      const trayRect = trayEl.getBoundingClientRect();
      const btnRect = press.btnEl.getBoundingClientRect();
      const inBand =
        e.clientY >= trayRect.top - 56 &&
        e.clientY <= btnRect.bottom + 56 &&
        e.clientX >= trayRect.left - 24 &&
        e.clientX <= trayRect.right + 24;

      if (!inBand) {
        setTrayHoveredOption(null);
        return;
      }

      let closestId = null;
      let bestDist = Infinity;
      trayEl.querySelectorAll('[data-reaction-opt]').forEach((opt) => {
        const r = opt.getBoundingClientRect();
        const d = Math.abs(e.clientX - (r.left + r.width / 2));
        if (d < bestDist) {
          bestDist = d;
          closestId = opt.dataset.reactionOpt;
        }
      });
      setTrayHoveredOption(closestId);
    }, { signal });

    const finishPress = (e) => {
      if (!press || e.pointerId !== press.pointerId) return;
      const curPress = press;
      clearTimeout(curPress.timer);
      press = null;

      if (!curPress.cancelled || curPress.trayOpened) {
        armClickSuppression(curPress.essay.id);
      }
      if (e.type === 'pointercancel') {
        close();
        return;
      }

      if (!curPress.trayOpened) {
        if (!curPress.cancelled) {
          const uid = getCurrentUserId();
          const cur = curPress.essay.reactions?.[uid] || null;
          applyEssayReaction(curPress.essay, cur ? null : 'love', curPress.btnEl);
        }
        return;
      }

      const chosen = tray?.hoveredId || null;
      if (chosen) {
        applyEssayReaction(curPress.essay, chosen, curPress.btnEl);
      }
      close();
    };
    window.addEventListener('pointerup', finishPress, { signal });
    window.addEventListener('pointercancel', finishPress, { signal });

    document.addEventListener('selectstart', (e) => {
      if (press) e.preventDefault();
    }, { signal });
  };

  return {
    bind,
    close,
    isOpen,
    syncConnected,
    getSummary,
    getAriaLabel,
    renderBtnInner
  };
}
