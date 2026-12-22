(() => {
  const MAX_RIPPLES = 12;
  const RIPPLE_LIFETIME = 4.5;

  const PALETTES = {
    ocean: {
      bg: [0.02, 0.05, 0.10],
      waveA: [0.06, 0.45, 0.78],
      waveB: [0.35, 0.86, 0.96],
      cssStroke: 'rgba(90, 218, 245, ',
      cssBg: '#060d1a',
    },
    aurora: {
      bg: [0.03, 0.04, 0.09],
      waveA: [0.16, 0.78, 0.56],
      waveB: [0.58, 0.36, 0.95],
      cssStroke: 'rgba(92, 224, 178, ',
      cssBg: '#070a17',
    },
    sunset: {
      bg: [0.08, 0.03, 0.06],
      waveA: [0.95, 0.34, 0.25],
      waveB: [1.0, 0.78, 0.32],
      cssStroke: 'rgba(255, 160, 88, ',
      cssBg: '#14070f',
    },
    mono: {
      bg: [0.04, 0.04, 0.05],
      waveA: [0.58, 0.60, 0.64],
      waveB: [0.96, 0.97, 0.99],
      cssStroke: 'rgba(235, 238, 245, ',
      cssBg: '#0a0a0d',
    },
  };

  const state = {
    palette: 'ocean',
    speed: 1.0,
    frequency: 26,
    trail: true,
    auto: true,
    paused: false,
    simTime: 0,
    lastFrame: performance.now(),
    lastTrailAt: 0,
    nextAutoAt: 1.0,
    isPointerDown: false,
    interacted: false,
    // Each ripple: { x (0..1), y (0..1 bottom-left origin for GL), born, strength }
    ripples: [],
  };

  const canvas = document.getElementById('rippleCanvas');
  const hint = document.getElementById('hint');
  const rendererBadge = document.getElementById('rendererBadge');

  function addRipple(clientX, clientY, strength = 1.0) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = (clientX - rect.left) / rect.width;
    const y = 1.0 - (clientY - rect.top) / rect.height;
    addNormalizedRipple(x, y, strength);
  }

  function addNormalizedRipple(x, y, strength = 1.0) {
    state.ripples.push({ x, y, born: state.simTime, strength });
    if (state.ripples.length > MAX_RIPPLES) {
      state.ripples.shift();
    }
  }

  function pruneRipples() {
    state.ripples = state.ripples.filter((r) => state.simTime - r.born < RIPPLE_LIFETIME);
  }

  function createWebGLRenderer() {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
    if (!gl) return null;

    const vertexSource = `
      attribute vec2 aPosition;
      void main() {
        gl_Position = vec4(aPosition, 0.0, 1.0);
      }
    `;

    const fragmentSource = `
      precision mediump float;
      const int MAX_RIPPLES = ${MAX_RIPPLES};

      uniform vec2 uResolution;
      uniform float uTime;
      uniform float uSpeed;
      uniform float uFrequency;
      uniform vec3 uBg;
      uniform vec3 uWaveA;
      uniform vec3 uWaveB;
      uniform vec4 uRipples[MAX_RIPPLES]; // xy: center (0..1), z: born time, w: strength

      void main() {
        vec2 uv = gl_FragCoord.xy / uResolution.xy;
        float aspect = uResolution.x / max(uResolution.y, 1.0);
        vec2 aspectVec = vec2(aspect, 1.0);

        float field = 0.0;
        float crest = 0.0;

        for (int i = 0; i < MAX_RIPPLES; i++) {
          vec4 rip = uRipples[i];
          if (rip.w <= 0.0) continue;

          float age = uTime - rip.z;
          if (age < 0.0 || age > ${RIPPLE_LIFETIME.toFixed(1)}) continue;

          float dist = length((uv - rip.xy) * aspectVec);
          float front = age * 0.36 * uSpeed;
          float band = dist - front;

          float envelope = exp(-pow(band * 5.2, 2.0)) * exp(-age * 0.72);
          float wave = sin(band * uFrequency) * envelope * rip.w;

          field += wave;
          crest += max(0.0, wave);
        }

        // Subtle ambient vignette
        float vig = 1.0 - smoothstep(0.35, 1.15, length((uv - 0.5) * vec2(aspect, 1.0)));
        vec3 color = uBg * (0.85 + 0.35 * vig);

        float mixA = clamp(abs(field) * 1.4, 0.0, 1.0);
        float mixB = clamp(pow(crest, 1.4) * 1.9, 0.0, 1.0);
        color = mix(color, uWaveA, mixA * 0.75);
        color += uWaveB * mixB * 0.65;

        gl_FragColor = vec4(color, 1.0);
      }
    `;

    function compile(type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    }

    const vert = compile(gl.VERTEX_SHADER, vertexSource);
    const frag = compile(gl.FRAGMENT_SHADER, fragmentSource);
    if (!vert || !frag) return null;

    const program = gl.createProgram();
    gl.attachShader(program, vert);
    gl.attachShader(program, frag);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      return null;
    }

    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
      gl.STATIC_DRAW
    );

    const posLoc = gl.getAttribLocation(program, 'aPosition');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const locs = {
      resolution: gl.getUniformLocation(program, 'uResolution'),
      time: gl.getUniformLocation(program, 'uTime'),
      speed: gl.getUniformLocation(program, 'uSpeed'),
      frequency: gl.getUniformLocation(program, 'uFrequency'),
      bg: gl.getUniformLocation(program, 'uBg'),
      waveA: gl.getUniformLocation(program, 'uWaveA'),
      waveB: gl.getUniformLocation(program, 'uWaveB'),
      ripples: Array.from({ length: MAX_RIPPLES }, (_, i) =>
        gl.getUniformLocation(program, `uRipples[${i}]`)
      ),
    };

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.floor(window.innerWidth * dpr));
      const height = Math.max(1, Math.floor(window.innerHeight * dpr));
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
      gl.uniform2f(locs.resolution, width, height);
    }

    function render() {
      const p = PALETTES[state.palette];
      gl.uniform1f(locs.time, state.simTime);
      gl.uniform1f(locs.speed, state.speed);
      gl.uniform1f(locs.frequency, state.frequency);
      gl.uniform3f(locs.bg, p.bg[0], p.bg[1], p.bg[2]);
      gl.uniform3f(locs.waveA, p.waveA[0], p.waveA[1], p.waveA[2]);
      gl.uniform3f(locs.waveB, p.waveB[0], p.waveB[1], p.waveB[2]);

      for (let i = 0; i < MAX_RIPPLES; i++) {
        const r = state.ripples[i];
        if (r) {
          gl.uniform4f(locs.ripples[i], r.x, r.y, r.born, r.strength);
        } else {
          gl.uniform4f(locs.ripples[i], -10, -10, -100, 0);
        }
      }

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    return { name: 'WebGL Shader', resize, render };
  }

  function createCanvas2DRenderer() {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
      canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function render() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const p = PALETTES[state.palette];

      ctx.fillStyle = p.cssBg;
      ctx.fillRect(0, 0, w, h);

      const scale = Math.max(w, h);
      state.ripples.forEach((r) => {
        const age = state.simTime - r.born;
        const alpha = Math.max(0, 1 - age / RIPPLE_LIFETIME) * r.strength;
        const baseRadius = age * 0.36 * state.speed * scale;
        const cx = r.x * w;
        const cy = (1 - r.y) * h;

        for (let ring = 0; ring < 3; ring++) {
          const radius = baseRadius - ring * 26;
          if (radius <= 0) continue;
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.lineWidth = Math.max(1, 3 - ring);
          ctx.strokeStyle = `${p.cssStroke}${Math.max(0, alpha * (1 - ring * 0.28)).toFixed(3)})`;
          ctx.stroke();
        }
      });
    }

    return { name: 'Canvas 2D Fallback', resize, render };
  }

  const renderer = createWebGLRenderer() || createCanvas2DRenderer();
  if (!renderer) {
    rendererBadge.textContent = 'Renderer: unsupported';
    return;
  }
  rendererBadge.textContent = `Renderer: ${renderer.name}`;
  renderer.resize();

  // Initial welcome ripple
  addNormalizedRipple(0.5, 0.5, 1.0);

  function markInteracted() {
    if (!state.interacted) {
      state.interacted = true;
      hint.classList.add('hidden');
    }
  }

  canvas.addEventListener('pointerdown', (e) => {
    state.isPointerDown = true;
    markInteracted();
    addRipple(e.clientX, e.clientY, 1.15);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!state.trail) return;
    if (!state.isPointerDown && e.pointerType === 'mouse') return;
    const now = performance.now();
    if (now - state.lastTrailAt > 90) {
      state.lastTrailAt = now;
      addRipple(e.clientX, e.clientY, 0.65);
    }
  });

  window.addEventListener('pointerup', () => {
    state.isPointerDown = false;
  });

  window.addEventListener('pointercancel', () => {
    state.isPointerDown = false;
  });

  window.addEventListener('resize', () => renderer.resize());

  // Controls UI
  const panelToggle = document.getElementById('panelToggle');
  const panelBody = document.getElementById('panelBody');
  const speedRange = document.getElementById('speedRange');
  const speedVal = document.getElementById('speedVal');
  const freqRange = document.getElementById('freqRange');
  const freqVal = document.getElementById('freqVal');
  const trailToggle = document.getElementById('trailToggle');
  const autoToggle = document.getElementById('autoToggle');
  const pauseBtn = document.getElementById('pauseBtn');
  const clearBtn = document.getElementById('clearBtn');
  const paletteBtns = [...document.querySelectorAll('.palette-btn')];

  function selectPalette(name) {
    if (!PALETTES[name]) return;
    state.palette = name;
    paletteBtns.forEach((btn) => btn.classList.toggle('active', btn.dataset.palette === name));
  }

  function togglePause() {
    state.paused = !state.paused;
    pauseBtn.textContent = state.paused ? 'Resume' : 'Pause';
  }

  panelToggle.addEventListener('click', () => {
    const isHidden = panelBody.hidden;
    panelBody.hidden = !isHidden;
    panelToggle.setAttribute('aria-expanded', String(isHidden));
  });

  paletteBtns.forEach((btn) => {
    btn.addEventListener('click', () => selectPalette(btn.dataset.palette));
  });

  speedRange.addEventListener('input', () => {
    state.speed = Number(speedRange.value);
    speedVal.textContent = state.speed.toFixed(1);
  });

  freqRange.addEventListener('input', () => {
    state.frequency = Number(freqRange.value);
    freqVal.textContent = String(state.frequency);
  });

  trailToggle.addEventListener('change', () => {
    state.trail = trailToggle.checked;
  });

  autoToggle.addEventListener('change', () => {
    state.auto = autoToggle.checked;
    if (state.auto) state.nextAutoAt = state.simTime + 0.6;
  });

  pauseBtn.addEventListener('click', togglePause);

  clearBtn.addEventListener('click', () => {
    state.ripples = [];
  });

  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select')) return;
    if (e.key === ' ') {
      e.preventDefault();
      togglePause();
    } else if (e.key.toLowerCase() === 'c') {
      state.ripples = [];
    } else if (['1', '2', '3', '4'].includes(e.key)) {
      const keys = Object.keys(PALETTES);
      selectPalette(keys[Number(e.key) - 1]);
    }
  });

  function frame(now) {
    const dt = Math.min(0.05, (now - state.lastFrame) / 1000);
    state.lastFrame = now;

    if (!state.paused) {
      state.simTime += dt;
      pruneRipples();
      if (state.auto && state.simTime >= state.nextAutoAt) {
        addNormalizedRipple(
          0.18 + Math.random() * 0.64,
          0.18 + Math.random() * 0.64,
          0.7 + Math.random() * 0.35
        );
        state.nextAutoAt = state.simTime + 1.8 + Math.random() * 1.6;
      }
    }

    renderer.render();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
})();
