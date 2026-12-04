/**
 * LumaPatch Interactive Mobile-App Controller
 * Handles Welcome Screen lock, continuous scroll-driven 3D choreography,
 * live 3D-to-2D callout leader arrows, telemetry HUD, 5-state alerts + adaptive
 * ochre reminder demo, and interactive 5-state pH chart.
 */
(function () {
  'use strict';

  const body = document.body;
  const appShell = document.getElementById('app-shell');
  const bgLayer = document.getElementById('bg-layer');
  const welcomeScreen = document.getElementById('welcome-screen');
  const btnStart = document.getElementById('btn-start');
  const scrollExperience = document.getElementById('scroll-experience');
  const topBar = document.getElementById('top-bar');
  const globalProgress = document.getElementById('global-progress');
  const swipeCue = document.getElementById('swipe-cue');

  const stickyViewport = document.querySelector('.sticky-viewport');
  const tutorialTrack = document.getElementById('tutorial-stage-track');
  const alertsSection = document.getElementById('step-alerts');
  const chartSection = document.getElementById('step-chart');
  const chartCard = document.querySelector('.chart-card');

  const uvAmbientGlow = document.getElementById('uv-ambient-glow');
  const uvButtonPointer = document.getElementById('uv-button-pointer');

  const patchArrowsSvg = document.getElementById('patch-arrows-svg');
  const deviceArrowsSvg = document.getElementById('device-arrows-svg');

  const calloutPatch1 = document.getElementById('callout-patch-1');
  const calloutPatch2 = document.getElementById('callout-patch-2');
  const calloutPatch3 = document.getElementById('callout-patch-3');

  const calloutDev1 = document.getElementById('callout-dev-1');
  const calloutDev2 = document.getElementById('callout-dev-2');

  const overlays = {
    patch: document.getElementById('overlay-patch'),
    device: document.getElementById('overlay-device'),
    mount: document.getElementById('overlay-mount'),
    camera: document.getElementById('overlay-camera'),
    guide: document.getElementById('overlay-guide'),
    uv: document.getElementById('overlay-uv')
  };

  // Telemetry HUD elements
  const teleAngle = document.getElementById('tele-angle');
  const teleAngleVal = document.getElementById('tele-angle-val');
  const teleAngleBadge = document.getElementById('tele-angle-badge');

  const teleDist = document.getElementById('tele-dist');
  const teleDistVal = document.getElementById('tele-dist-val');
  const teleDistBadge = document.getElementById('tele-dist-badge');

  const teleLight = document.getElementById('tele-light');
  const teleLightVal = document.getElementById('tele-light-val');
  const teleLightBadge = document.getElementById('tele-light-badge');

  const teleCaptureBanner = document.getElementById('tele-capture-banner');

  const alertCards = Array.from(document.querySelectorAll('.alert-card'));
  const stepPills = Array.from(document.querySelectorAll('.step-pill'));

  // Adaptive Reminder Demo
  const remTabs = Array.from(document.querySelectorAll('.rem-tab'));
  const remTime = document.getElementById('rem-time');
  const remTitle = document.getElementById('rem-title');
  const remBody = document.getElementById('rem-body');

  const reminderPresets = {
    infection: {
      time: 'Ogni 2 ore · Urgente',
      title: '⚠️ Promemoria monitoraggio',
      body: 'Stato rilevato: <strong>Infezione grave</strong>. Nuovo controllo programmato: esegui una scansione con il modulo UV-A per aggiornare il diario del pH e contatta il medico.'
    },
    attention: {
      time: 'Ogni 6–12 ore · Attenzione',
      title: '⚠️ Promemoria monitoraggio',
      body: 'Nuovo controllo programmato: esegui una scansione con il modulo UV-A per aggiornare il diario del pH.'
    },
    improving: {
      time: 'Ogni 12 ore · In miglioramento',
      title: '⚠️ Promemoria monitoraggio',
      body: 'Stato rilevato: <strong>In miglioramento</strong>. Nuovo controllo programmato: esegui una scansione con il modulo UV-A per aggiornare il diario del pH.'
    },
    healing: {
      time: 'Ogni 24 ore · In guarigione',
      title: '⚠️ Promemoria monitoraggio',
      body: 'Stato rilevato: <strong>In stato di guarigione</strong>. Nuovo controllo programmato: esegui una scansione con il modulo UV-A per aggiornare il diario del pH.'
    },
    healed: {
      time: 'Conferma medica · Guarito',
      title: '⚠️ Promemoria monitoraggio',
      body: 'Stato rilevato: <strong>Guarito</strong>. Esegui la scansione finale con il modulo UV-A e attendi la conferma del medico prima della rimozione.'
    }
  };

  remTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const stateKey = tab.getAttribute('data-state');
      const preset = reminderPresets[stateKey];
      if (!preset) return;
      remTabs.forEach((t) => t.classList.toggle('active', t === tab));
      remTime.textContent = preset.time;
      remTitle.textContent = preset.title;
      remBody.innerHTML = preset.body;
    });
  });

  const canvas = document.getElementById('webgl-canvas');
  const scene3d = new window.LumaScene3D(canvas);

  let started = false;
  let smoothedProgress = 0;
  let targetProgress = 0;
  let lastTimestamp = performance.now();
  let activeOverlayName = 'patch';

  function isShellScrollMode() {
    if (!scrollExperience) return false;
    const style = window.getComputedStyle(scrollExperience);
    return style.overflowY === 'auto' || style.overflowY === 'scroll';
  }

  function getScrollTop() {
    return isShellScrollMode() ? scrollExperience.scrollTop : window.scrollY;
  }

  function getViewportHeight() {
    return isShellScrollMode() ? scrollExperience.clientHeight : window.innerHeight;
  }

  function getMaxScroll() {
    if (isShellScrollMode()) {
      return Math.max(1, scrollExperience.scrollHeight - scrollExperience.clientHeight);
    }
    return Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  }

  function getShellTop() {
    return isShellScrollMode() ? scrollExperience.getBoundingClientRect().top : 0;
  }

  function scrollToPosition(top, behavior) {
    if (isShellScrollMode()) {
      scrollExperience.scrollTo({ top: Math.max(0, top), behavior });
    } else {
      window.scrollTo({ top: Math.max(0, top), behavior });
    }
  }

  // Prevent scroll keys while welcome screen is locked
  window.addEventListener('keydown', (e) => {
    if (!started && ['Space', 'ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'End', 'Home'].includes(e.code)) {
      e.preventDefault();
    }
  }, { passive: false });

  btnStart.addEventListener('click', () => {
    if (started) return;
    started = true;

    welcomeScreen.classList.add('leaving');
    body.classList.remove('locked');
    scrollExperience.classList.remove('is-hidden');
    topBar.classList.remove('hidden');

    scrollToPosition(0, 'instant');
    scene3d.resize();
    updateScrollState();
  });

  stepPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      const targetId = pill.getAttribute('data-target');
      const el = document.getElementById(targetId);
      if (!el) return;

      const rect = el.getBoundingClientRect();
      const targetTop = getScrollTop() + (rect.top - getShellTop());
      scrollToPosition(targetTop, 'smooth');
    });
  });

  // Alert cards click selection scrolls smoothly into focus & syncs reminder demo
  const alertStateKeys = ['infection', 'attention', 'improving', 'healing', 'healed'];
  function setActiveAlert(idx, syncReminder = true) {
    alertCards.forEach((c, i) => c.classList.toggle('active', i === idx));
    if (syncReminder) {
      const key = alertStateKeys[idx];
      const matchingTab = remTabs.find((t) => t.getAttribute('data-state') === key);
      if (matchingTab) matchingTab.click();
    }
  }

  alertCards.forEach((card, idx) => {
    card.addEventListener('click', () => {
      setActiveAlert(idx, true);
      if (!alertsSection) return;
      const trackTop = getScrollTop() + (alertsSection.getBoundingClientRect().top - getShellTop());
      const trackScrollable = Math.max(1, alertsSection.offsetHeight - getViewportHeight());
      const targetOffset = trackTop + trackScrollable * ((idx + 0.5) / alertCards.length);
      scrollToPosition(targetOffset, 'smooth');
    });
  });

  // Interactive Chart Points & Milestones
  const chartPoints = Array.from(document.querySelectorAll('.chart-pt'));
  const milestoneBoxes = Array.from(document.querySelectorAll('.svg-milestone'));
  const readoutDay = document.getElementById('readout-day');
  const readoutPh = document.getElementById('readout-ph');

  function selectChartPoint(pt) {
    if (!pt) return;
    chartPoints.forEach((el) => el.classList.remove('is-selected'));
    pt.classList.add('is-selected');
    readoutDay.textContent = pt.getAttribute('data-day');
    readoutPh.textContent = pt.getAttribute('data-ph');
  }

  chartPoints.forEach((pt) => {
    pt.addEventListener('mouseenter', () => selectChartPoint(pt));
    pt.addEventListener('click', () => selectChartPoint(pt));
    pt.addEventListener('focus', () => selectChartPoint(pt));
  });

  milestoneBoxes.forEach((box) => {
    box.addEventListener('click', () => {
      const dayIdx = Number(box.getAttribute('data-target-day'));
      if (chartPoints[dayIdx]) selectChartPoint(chartPoints[dayIdx]);
    });
  });

  const btnReplay = document.getElementById('btn-replay');
  if (btnReplay) {
    btnReplay.addEventListener('click', () => {
      scrollToPosition(0, 'smooth');
    });
  }

  function setActiveOverlay(name) {
    activeOverlayName = name;
    Object.entries(overlays).forEach(([key, el]) => {
      if (!el) return;
      el.classList.toggle('visible', key === name);
    });
  }

  function setActivePill(targetId) {
    stepPills.forEach((pill) => {
      const isActive = pill.getAttribute('data-target') === targetId;
      const wasActive = pill.classList.contains('active');
      pill.classList.toggle('active', isActive);
      if (isActive && !wasActive) {
        pill.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
    });
  }

  function updateTelemetryHUD(p) {
    const angleOk = p >= 0.635;
    const distOk = p >= 0.695;
    const lightOk = p >= 0.745;
    const captured = p >= 0.755;

    teleAngle.classList.toggle('ok', angleOk);
    teleAngleVal.textContent = angleOk ? 'Allineamento centrato (0°)' : 'Inclina di 12° a destra';
    teleAngleBadge.textContent = angleOk ? 'OK ✓' : 'Guida';

    teleDist.classList.toggle('ok', distOk);
    teleDistVal.textContent = distOk ? 'Distanza ottimale (10 cm)' : 'Avvicinati a 10 cm';
    teleDistBadge.textContent = distOk ? 'OK ✓' : (angleOk ? 'Regola' : 'Attesa');

    teleLight.classList.toggle('ok', lightOk);
    teleLightVal.textContent = lightOk ? 'Luce ambientale ottimale' : 'Luce nella stanza non ottimale';
    teleLightBadge.textContent = lightOk ? 'OK ✓' : (distOk ? 'Regola' : 'Verifica');

    teleCaptureBanner.classList.toggle('active', captured);

    const showPointer = p >= 0.66 && p <= 0.82;
    uvButtonPointer.classList.toggle('visible', showPointer);
  }

  function getElementAnchorPoint(el, containerRect, mode) {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const relLeft = r.left - containerRect.left;
    const relTop = r.top - containerRect.top;
    if (mode === 'bottom-center') {
      return { x: relLeft + r.width * 0.55, y: relTop + r.height };
    }
    if (mode === 'top-center') {
      return { x: relLeft + r.width * 0.5, y: relTop };
    }
    if (mode === 'top-left') {
      return { x: relLeft + r.width * 0.25, y: relTop };
    }
    if (mode === 'right-mid') {
      return { x: relLeft + r.width, y: relTop + r.height * 0.5 };
    }
    return { x: relLeft + r.width * 0.5, y: relTop + r.height * 0.5 };
  }

  function buildArrowSVGContent(pairs) {
    let html = `
      <defs>
        <marker id="leader-arrow-head" markerWidth="7" markerHeight="7" refX="5.5" refY="3.5" orient="auto">
          <path d="M0,1 L6,3.5 L0,6 Z" fill="#24466B" />
        </marker>
      </defs>
    `;
    pairs.forEach(({ from, to }) => {
      if (!from || !to) return;
      const midY = (from.y + to.y) * 0.5;
      const pathD = `M ${from.x.toFixed(1)} ${from.y.toFixed(1)} C ${from.x.toFixed(1)} ${midY.toFixed(1)}, ${to.x.toFixed(1)} ${midY.toFixed(1)}, ${to.x.toFixed(1)} ${to.y.toFixed(1)}`;
      html += `
        <path d="${pathD}" fill="none" stroke="#24466B" stroke-width="1.8" stroke-linecap="round" marker-end="url(#leader-arrow-head)" />
        <circle cx="${from.x.toFixed(1)}" cy="${from.y.toFixed(1)}" r="3.2" fill="#A9D2F2" stroke="#24466B" stroke-width="1.4" />
      `;
    });
    return html;
  }

  function updateDynamicCalloutArrows() {
    if (!stickyViewport) return;
    const anchors = scene3d.getProjectedAnchors();
    if (!anchors) return;

    const vpRect = stickyViewport.getBoundingClientRect();

    if (activeOverlayName === 'patch' && patchArrowsSvg) {
      const headerEl = overlays.patch.querySelector('.stage-header');
      if (headerEl && calloutPatch1) {
        const minTop = headerEl.getBoundingClientRect().bottom - vpRect.top + 8;
        calloutPatch1.style.top = `${Math.max(172, minTop).toFixed(1)}px`;
      }
      const f1 = getElementAnchorPoint(calloutPatch1, vpRect, 'bottom-center');
      const f2 = getElementAnchorPoint(calloutPatch2, vpRect, 'top-center');
      const f3 = getElementAnchorPoint(calloutPatch3, vpRect, 'top-left');
      patchArrowsSvg.innerHTML = buildArrowSVGContent([
        { from: f1, to: anchors.patchBacking },
        { from: f2, to: anchors.patchGel },
        { from: f3, to: anchors.patchMarker }
      ]);
    } else if (activeOverlayName === 'device' && deviceArrowsSvg) {
      const headerEl = overlays.device.querySelector('.stage-header');
      if (headerEl && calloutDev1) {
        const minTop = headerEl.getBoundingClientRect().bottom - vpRect.top + 8;
        calloutDev1.style.top = `${Math.max(172, minTop).toFixed(1)}px`;
      }
      const d1 = getElementAnchorPoint(calloutDev1, vpRect, 'bottom-center');
      const d2 = getElementAnchorPoint(calloutDev2, vpRect, 'top-left');
      deviceArrowsSvg.innerHTML = buildArrowSVGContent([
        { from: d1, to: anchors.devClip },
        { from: d2, to: anchors.devLens }
      ]);
    }

    if (activeOverlayName === 'guide' && anchors.devButton && uvButtonPointer) {
      const ptrWidth = uvButtonPointer.offsetWidth || 90;
      const clampedX = Math.min(vpRect.width - ptrWidth - 6, Math.max(14, anchors.devButton.x + 8));
      const clampedY = Math.min(vpRect.height - 230, Math.max(150, anchors.devButton.y - 12));
      uvButtonPointer.style.left = `${clampedX.toFixed(1)}px`;
      uvButtonPointer.style.top = `${clampedY.toFixed(1)}px`;
    }
  }

  function updateScrollState() {
    const scrollY = getScrollTop();
    const viewportH = getViewportHeight();
    const shellTop = getShellTop();
    const maxScroll = getMaxScroll();
    const totalPct = Math.min(100, Math.max(0, (scrollY / maxScroll) * 100));
    globalProgress.style.width = `${totalPct.toFixed(2)}%`;

    if (!started) return;

    const tutTop = scrollY + (tutorialTrack.getBoundingClientRect().top - shellTop);
    const tutScrollable = Math.max(1, tutorialTrack.offsetHeight - viewportH);
    const tutP = Math.min(1, Math.max(0, (scrollY - tutTop) / tutScrollable));
    targetProgress = tutP;

    const alertsRect = alertsSection.getBoundingClientRect();
    const alertsTopRel = alertsRect.top - shellTop;
    const alertsScrollable = Math.max(1, alertsSection.offsetHeight - viewportH);
    const alertsP = Math.min(1, Math.max(0, -alertsTopRel / alertsScrollable));
    const chartRect = chartSection.getBoundingClientRect();
    const chartTopRel = chartRect.top - shellTop;
    const inChart = chartTopRel < viewportH * 0.52;
    const inAlerts = !inChart && alertsTopRel < viewportH * 0.45;

    if (swipeCue) {
      swipeCue.style.opacity = tutP > 0.92 ? '0' : '0.75';
    }

    const uvActive = tutP >= 0.78 && tutP <= 0.96;
    const uvStrength = uvActive
      ? Math.min(1, (tutP - 0.78) / 0.06) * (1 - Math.max(0, (tutP - 0.92) / 0.04))
      : 0;
    uvAmbientGlow.style.opacity = (uvStrength * 0.9).toFixed(2);

    if (inChart) {
      setActiveOverlay(null);
      setActivePill('step-chart');
      bgLayer.style.backgroundColor = '#EFF7FF';
      if (chartTopRel < viewportH * 0.85) {
        chartCard.classList.add('animated');
      }
    } else if (inAlerts) {
      setActiveOverlay(null);
      setActivePill('step-alerts');
      bgLayer.style.backgroundColor = '#DCEEFF';

      const activeIdx = Math.min(
        alertCards.length - 1,
        Math.max(0, Math.floor(alertsP * alertCards.length))
      );
      setActiveAlert(activeIdx, true);
    } else {
      if (tutP < 0.16) {
        setActiveOverlay('patch');
        setActivePill('step-patch');
        bgLayer.style.backgroundColor = '#DCEEFF';
      } else if (tutP < 0.28) {
        setActiveOverlay('device');
        setActivePill('step-device');
        bgLayer.style.backgroundColor = '#EFF7FF';
      } else if (tutP < 0.44) {
        setActiveOverlay('mount');
        setActivePill('step-mount');
        bgLayer.style.backgroundColor = '#DCEEFF';
      } else if (tutP < 0.56) {
        setActiveOverlay('camera');
        setActivePill('step-guide');
        bgLayer.style.backgroundColor = '#EFF7FF';
      } else if (tutP < 0.78) {
        setActiveOverlay('guide');
        setActivePill('step-guide');
        bgLayer.style.backgroundColor = '#DCEEFF';
      } else {
        setActiveOverlay('uv');
        setActivePill('step-uv');
        bgLayer.style.backgroundColor = '#EFF7FF';
      }

      updateTelemetryHUD(tutP);
    }
  }

  function animate(now) {
    const dt = Math.min(0.05, (now - lastTimestamp) / 1000);
    lastTimestamp = now;

    smoothedProgress += (targetProgress - smoothedProgress) * 0.16;
    scene3d.setScrollProgress(smoothedProgress);
    scene3d.update(dt);
    updateDynamicCalloutArrows();

    requestAnimationFrame(animate);
  }

  window.addEventListener('scroll', updateScrollState, { passive: true });
  if (scrollExperience) {
    scrollExperience.addEventListener('scroll', updateScrollState, { passive: true });
  }
  window.addEventListener('resize', () => {
    scene3d.resize();
    updateScrollState();
  });

  setActiveOverlay('patch');
  requestAnimationFrame(animate);
})();
