// Home video carousel behavior — served as a static same-origin file
// BY DESIGN: the CSP is script-src 'self' (no unsafe-inline), so an
// Astro-inlined component script is silently dead on the real host
// (DECISIONS 2026-08-14, CSP inline-script gap). Globally forcing
// scripts external via assetsInlineLimit:0 regressed every page's
// inlined CSS (+~70ms LCP on the heaviest page — the CI catch), so the
// externalization is scoped to exactly this file. Behavior contract
// lives in src/components/VideoCarousel.astro.
//
// PHONES (2026-09-03, DECISIONS same date — "the carousel doesn't
// autoplay on phones", reported from Android): prefers-reduced-motion no
// longer gates playback (operator decision: the films are content with a
// pause control; only the CSS crossfade stands down), a refused play()
// is retried inside the person's first gesture, and the built <video>
// carries the muted + playsinline ATTRIBUTES as well as the properties.
//
// SOUND (2026-09-30, DECISIONS same date): the films carry their own
// sound and still start muted — a browser starts a film by itself only
// muted. The Sound button switches it on for the film playing and for
// every film after it, until the person switches it off.
//  - WebKit (every browser on an iPhone) lets a player start with sound
//    only when that one player was made, or unmuted, inside a tap. So
//    the tap that turns sound on makes the player of every film and
//    unmutes each one right there; the films not yet needed are made
//    with preload "none" and fetch nothing until their turn comes.
//  - If a browser still refuses to start a film with sound, that film
//    plays muted and the button shows off (the treatment-video.js
//    fallback); one more tap turns it back on.
//  - One soundtrack at a time: turning sound on here mutes any other
//    film on the page, and unmuting another film turns this one off.
//  - A hidden tab pauses the films, so sound never plays on unseen.
// STOP ANIMATIONS (2026-12-01, DECISIONS same date): the accessibility
// menu sets data-a11y-motion="off" on <html>. While it is off the films
// do not start by themselves (coming into view, a tab becoming visible,
// the first-gesture retry); films that are playing when the switch is
// thrown are paused, and that is not the visitor's pause, so switching
// back resumes them. The visitor's own press (the play button, a
// progress bar) always plays.
// CAPTIONS: the CC button shows each film's captions track. Until the
// person presses it, the button follows the device (a phone with
// captions switched on shows them by itself); after, their choice holds.
const stage = document.querySelector('[data-vc-stage]');
if (stage) {
  const slideEls = [...stage.querySelectorAll('.vc-slide')];
  const bars = [...document.querySelectorAll('.vc-bar')];
  const fills = bars.map((b) => b.querySelector('.vc-fill'));
  const toggle = document.querySelector('.vc-toggle');
  const soundBtn = document.querySelector('.vc-sound');
  const ccBtn = document.querySelector('.vc-cc');
  let current = 0;
  let playing = false;
  let userPaused = false;
  let inView = false;
  let unlockArmed = false;
  let soundOn = false;
  let ccOn = false;
  let ccTouched = false;
  // The page and this file are cached apart (five minutes each), so just
  // after a release one can be newer than the other: the two buttons may
  // be missing, and the films must still play.
  const press = (btn, on) => btn && btn.setAttribute('aria-pressed', String(on));
  const motionOff = () => document.documentElement.getAttribute('data-a11y-motion') === 'off';

  const setCc = (on) => {
    ccOn = on;
    for (const el of slideEls) {
      const v = el.querySelector('video');
      if (v && v.textTracks[0]) v.textTracks[0].mode = on ? 'showing' : 'disabled';
    }
    press(ccBtn, on);
  };

  // Facade: the <video> exists only after this runs for its slide.
  // `cold` makes the player without fetching anything (see SOUND above);
  // a later warm call starts the fetch.
  const buildVideo = (el, i, cold) => {
    let v = el.querySelector('video');
    if (v) {
      if (!cold && v.preload !== 'auto') {
        v.preload = 'auto';
        v.load();
      }
      return v;
    }
    v = document.createElement('video');
    v.muted = true;
    v.preload = cold ? 'none' : 'auto';
    // Attributes beside the properties: iOS is known to check the
    // `muted` attribute on a script-built element when deciding whether
    // it may start without a gesture; the legacy inline attribute is
    // for older WebKit.
    v.setAttribute('muted', '');
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    v.setAttribute('aria-label', el.dataset.label);
    // Per-slide tempo (data-rate; unset = 1). Both properties so a
    // media reload keeps the rate, and re-asserted on loadedmetadata
    // and play — some engines (Safari/iOS) reset the rate when
    // playback (re)starts. Captions/progress key off media time, so
    // they stay in sync at any rate.
    const rate = parseFloat(el.dataset.rate || '1');
    v.defaultPlaybackRate = v.playbackRate = rate;
    v.addEventListener('loadedmetadata', () => {
      v.playbackRate = rate;
    });
    v.addEventListener('play', () => {
      v.playbackRate = rate;
    });
    const source = document.createElement('source');
    source.src = el.dataset.file;
    source.type = 'video/mp4';
    const track = document.createElement('track');
    track.kind = 'captions';
    track.src = el.dataset.vtt;
    track.srclang = 'en';
    track.label = 'English';
    v.append(source, track);
    if (ccOn) track.track.mode = 'showing';
    v.textTracks.addEventListener('change', () => {
      const showing = track.track.mode === 'showing';
      if (showing === ccOn) return;
      if (ccTouched) track.track.mode = ccOn ? 'showing' : 'disabled';
      else setCc(showing);
    });
    v.addEventListener('timeupdate', () => {
      if (i === current && v.duration) {
        fills[i].style.transform = `scaleX(${v.currentTime / v.duration})`;
      }
    });
    v.addEventListener('ended', () => {
      if (i === current) show((current + 1) % slideEls.length, !userPaused);
    });
    el.append(v);
    if (!cold) v.load();
    return v;
  };

  const sync = () => {
    toggle.dataset.state = playing ? 'playing' : 'paused';
    toggle.setAttribute('aria-label', playing ? 'Pause the films' : 'Play the films');
  };

  // `gesture` is true only inside the person's tap on the Sound button.
  const setSound = (on, gesture) => {
    soundOn = on;
    slideEls.forEach((el, i) => {
      const v = on && gesture ? buildVideo(el, i, true) : el.querySelector('video');
      if (!v) return;
      v.muted = !on;
      if (!on) v.setAttribute('muted', '');
    });
    press(soundBtn, on);
    if (on) {
      for (const o of document.querySelectorAll('video')) {
        if (!stage.contains(o) && !o.muted) o.muted = true;
      }
    }
  };

  // A play() the phone refuses (iOS Low Power Mode, battery/data modes —
  // no user activation yet) is retried INSIDE the person's first
  // gesture, which is exactly what those policies wait for. A
  // touch-scroll's touchend counts, so the first scroll unlocks the
  // band. One-shot; re-armed only by another refusal.
  const armUnlock = () => {
    if (unlockArmed) return;
    unlockArmed = true;
    const events = ['touchend', 'pointerup', 'keydown'];
    const retry = () => {
      events.forEach((t) => document.removeEventListener(t, retry, true));
      unlockArmed = false;
      if (inView && !userPaused && !playing && !motionOff()) play();
    };
    events.forEach((t) => document.addEventListener(t, retry, { capture: true, passive: true }));
  };

  const play = () => {
    const v = buildVideo(slideEls[current], current);
    v.muted = !soundOn;
    const started = () => {
      playing = true;
      sync();
    };
    const refused = () => {
      playing = false;
      sync();
      armUnlock();
    };
    v.play()
      .then(started)
      .catch((err) => {
        // Refused WITH sound: carry on muted and show the button off.
        if (soundOn && !v.muted && err && err.name === 'NotAllowedError') {
          setSound(false);
          v.play().then(started).catch(refused);
        } else refused();
      });
    // Warm the next slide so the crossfade lands on ready frames.
    const next = (current + 1) % slideEls.length;
    buildVideo(slideEls[next], next);
  };

  const pause = () => {
    const v = slideEls[current].querySelector('video');
    if (v) v.pause();
    playing = false;
    sync();
  };

  const show = (i, autoplay) => {
    if (i === current) {
      if (autoplay) play();
      else pause();
      return;
    }
    const prev = slideEls[current].querySelector('video');
    if (prev) prev.pause();
    slideEls[current].classList.remove('is-active');
    fills[current].style.transform = 'scaleX(0)';
    current = i;
    const el = slideEls[current];
    el.classList.add('is-active');
    const v = el.querySelector('video');
    if (v) v.currentTime = 0;
    bars.forEach((b, n) => b.setAttribute('aria-current', n === current ? 'true' : 'false'));
    playing = false;
    if (autoplay) play();
    else sync();
  };

  bars.forEach((b, i) =>
    b.addEventListener('click', () => {
      userPaused = false;
      show(i, true);
    })
  );

  toggle.addEventListener('click', () => {
    if (playing) {
      userPaused = true;
      pause();
    } else {
      userPaused = false;
      play();
    }
  });

  if (soundBtn) soundBtn.addEventListener('click', () => {
    setSound(!soundOn, true);
    // A browser that paused the film because the unmute had no gesture
    // behind it (a scripted click) is caught here: play() falls back.
    if (soundOn && playing) play();
  });

  if (ccBtn) ccBtn.addEventListener('click', () => {
    ccTouched = true;
    setCc(!ccOn);
  });

  // Another film on the page was unmuted: this one goes quiet.
  document.addEventListener(
    'volumechange',
    (e) => {
      const o = e.target;
      if (soundOn && o instanceof HTMLMediaElement && !stage.contains(o) && !o.muted) setSound(false);
    },
    true
  );

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (playing) pause();
    } else if (inView && !userPaused && !playing && !motionOff()) play();
  });

  document.addEventListener('ng:motion', () => {
    if (motionOff()) {
      if (playing) pause();
    } else if (inView && !userPaused && !playing && !document.hidden) play();
  });

  // Autoplay only once the stage is actually on screen; pause when it
  // leaves; never resume over an explicit user pause. Since 2026-09-03
  // this runs under prefers-reduced-motion too (operator decision: the
  // films are content; the CSS crossfade is what stands down).
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        inView = e.isIntersecting;
        if (inView) {
          if (!userPaused && !playing && !motionOff()) play();
        } else if (playing) {
          pause();
        }
      }
    },
    { threshold: 0.35 }
  );
  io.observe(stage);
}
