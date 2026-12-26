(() => {
  if (window.__zenSwirl) return window.__zenSwirl(); // second click closes

  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#000';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<canvas style="width:100%;height:100%;display:block;touch-action:none"></canvas>
  <a href="https://github.com/apoorvarshneya" target="_blank" rel="noopener" aria-label="GitHub profile"
    style="position:absolute;top:18px;right:18px;width:46px;height:46px;border-radius:50%;overflow:hidden;background:#161b22;box-shadow:0 0 0 2px #fff6,0 0 18px #0008;display:block">
    <canvas width="96" height="96" style="width:100%;height:100%;display:block"></canvas></a>`;
  document.documentElement.appendChild(host);
  const [canvas, face] = root.querySelectorAll('canvas');

  // GitHub mark first, replaced by the profile picture once it arrives
  const fc = face.getContext('2d');
  fc.save(); fc.translate(16, 16); fc.scale(4, 4); fc.fillStyle = '#fff';
  fc.fill(new Path2D('M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z'));
  fc.restore();
  if (window.chrome && chrome.runtime) chrome.runtime.sendMessage('avatar', async url => {
    if (!url) return;
    const bytes = Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0));
    fc.drawImage(await createImageBitmap(new Blob([bytes])), 0, 0, 96, 96);
  });

  // Whole fluid runs on the GPU
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) { host.remove(); alert('Zen Swirl needs WebGL2 graphics.'); return; }

  const HEAD = '#version 300 es\nprecision highp float;precision highp sampler2D;';
  function program(fs, vs) {
    const p = gl.createProgram();
    for (const [type, src] of [
      [gl.VERTEX_SHADER, HEAD + (vs || 'out vec2 uv;void main(){uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(uv*2.-1.,0,1);}')],
      [gl.FRAGMENT_SHADER, HEAD + 'out vec4 o;' + fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    return p;
  }
  function run(p, target, uniforms, mode = gl.TRIANGLES, count = 3) {
    gl.useProgram(p);
    let unit = 0;
    for (const [name, val] of Object.entries(uniforms)) {
      const loc = gl.getUniformLocation(p, name);
      if (val.tex) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, val.tex); gl.uniform1i(loc, unit++); }
      else if (typeof val === 'number') gl.uniform1f(loc, val);
      else gl['uniform' + val.length + 'fv'](loc, val);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, target ? target.w : canvas.width, target ? target.h : canvas.height);
    gl.drawArrays(mode, 0, count);
  }
  let made = [];
  function target(w, h, full) {
    const tex = gl.createTexture(), fbo = gl.createFramebuffer(), f = full ? gl.NEAREST : gl.LINEAR;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, f], [gl.TEXTURE_MAG_FILTER, f], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]])
      gl.texParameteri(gl.TEXTURE_2D, k, val);
    gl.texStorage2D(gl.TEXTURE_2D, 1, full ? gl.RGBA32F : gl.RGBA16F, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    made.push([tex, fbo]);
    return { tex, fbo, w, h };
  }
  const pair = (w, h, full) => ({ a: target(w, h, full), b: target(w, h, full), swap() { [this.a, this.b] = [this.b, this.a]; } });

  const IN = 'in vec2 uv;';
  const NB = 'uniform vec2 px;\n#define L texture(t,uv-vec2(px.x,0))\n#define R texture(t,uv+vec2(px.x,0))\n#define B texture(t,uv-vec2(0,px.y))\n#define T texture(t,uv+vec2(0,px.y))\n';
  const splatP = program(IN + 'uniform sampler2D t;uniform vec2 a,b;uniform vec3 val;uniform float asp,rad;void main(){vec2 p=uv-a,d=b-a;p.x*=asp;d.x*=asp;float h=clamp(dot(p,d)/max(dot(d,d),1e-6),0.,1.);vec2 q=p-d*h;o=texture(t,uv)+vec4(val*exp(-dot(q,q)/rad),0);}');
  const curlP = program(IN + 'uniform sampler2D t;' + NB + 'void main(){o=vec4(.5*(R.y-L.y-T.x+B.x));}');
  const vortP = program(IN + 'uniform sampler2D t,v;uniform float dt;' + NB + 'void main(){vec2 f=vec2(abs(T.x)-abs(B.x),abs(R.x)-abs(L.x));f/=length(f)+1e-4;f*=28.*texture(t,uv).x;f.y=-f.y;o=vec4(clamp(texture(v,uv).xy+f*dt,-900.,900.),0,1);}');
  const divP = program(IN + 'uniform sampler2D t;' + NB + 'void main(){o=vec4(.5*(R.x-L.x+T.y-B.y));}');
  const presP = program(IN + 'uniform sampler2D t,d;' + NB + 'void main(){o=vec4((L.x+R.x+B.x+T.x-texture(d,uv).x)*.25);}');
  const gradP = program(IN + 'uniform sampler2D t,v;' + NB + 'void main(){o=vec4(texture(v,uv).xy-.5*vec2(R.x-L.x,T.x-B.x),0,1);}');
  const advP = program(IN + 'uniform sampler2D v,s;uniform vec2 px;uniform float dt,keep;void main(){o=texture(s,uv-dt*px*texture(v,uv).xy)*keep;}');
  const moveP = program(IN + 'uniform sampler2D s,v;uniform vec2 px;uniform float dt,seed;float r(vec2 c){return fract(sin(dot(c,vec2(12.9898,78.233)))*43758.5453);}void main(){vec2 p=texture(s,uv).xy;vec2 vel=texture(v,p).xy*px;p+=vel*dt;if(r(uv+seed)<.002||p!=clamp(p,0.,1.))p=vec2(r(uv+seed*1.3),r(uv.yx+seed*2.1));o=vec4(p,length(vel),1);}');
  const dotP = program('in vec3 c;void main(){o=vec4(c,1);}',
    'uniform sampler2D s;uniform vec3 tint,hot;uniform float ps;out vec3 c;void main(){int w=textureSize(s,0).x;vec4 p=texelFetch(s,ivec2(gl_VertexID%w,gl_VertexID/w),0);float k=clamp(p.z*4.,0.,1.);c=mix(tint,hot,k)*(.025+.17*k);gl_Position=vec4(p.xy*2.-1.,0,1);gl_PointSize=ps;}');
  const fillP = program('uniform vec4 col;void main(){o=col;}');
  const brightP = program(IN + 'uniform sampler2D a,b;void main(){vec3 c=texture(a,uv).rgb+texture(b,uv).rgb;o=vec4(max(c-.25,0.),1);}');
  const blurP = program(IN + 'uniform sampler2D t;uniform vec2 d;void main(){o=texture(t,uv)*.227+(texture(t,uv+d*1.385)+texture(t,uv-d*1.385))*.316+(texture(t,uv+d*3.23)+texture(t,uv-d*3.23))*.07;}');
  const showP = program(IN + 'uniform sampler2D a,b,c;void main(){vec3 x=texture(a,uv).rgb*.75+texture(b,uv).rgb+texture(c,uv).rgb*1.2;o=vec4(1.-exp(-x*1.5),1);}');

  let vel, dye, pres, part, trail, cur, dv, bloom, px, asp, COUNT;
  function resize() {
    for (const [tex, fbo] of made) { gl.deleteTexture(tex); gl.deleteFramebuffer(fbo); }
    made = [];
    const d = Math.min(devicePixelRatio || 1, 1.5);
    const W = canvas.width = Math.round(innerWidth * d), H = canvas.height = Math.round(innerHeight * d);
    asp = W / H;
    const sw = 256, sh = Math.max(64, Math.round(sw / asp));
    px = [1 / sw, 1 / sh];
    vel = pair(sw, sh); pres = pair(sw, sh); cur = target(sw, sh); dv = target(sw, sh);
    dye = pair(sw * 4, sh * 4); trail = target(W, H); bloom = pair(W >> 3, H >> 3);
    const n = innerWidth < 900 ? 256 : 512;
    COUNT = n * n; part = pair(n, n, true);
    const data = new Float32Array(COUNT * 4).map(() => Math.random());
    gl.bindTexture(gl.TEXTURE_2D, part.a.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, n, gl.RGBA, gl.FLOAT, data);
  }

  const color = h => [0, 8, 4].map(n => { const k = (n + h / 30) % 12; return .5 - .5 * Math.max(-1, Math.min(k - 3, 9 - k, 1)); });
  function splat(a, b, force, c, rad) {
    run(splatP, vel.b, { t: vel.a, a, b, asp, rad, val: [force[0], force[1], 0] }); vel.swap();
    run(splatP, dye.b, { t: dye.a, a, b, asp, rad, val: c }); dye.swap();
  }

  let hue = 200, mouse = null, queue = [], idle = 999, t = 0, last = 0, raf;
  canvas.addEventListener('pointermove', e => {
    const m = [e.clientX / innerWidth, 1 - e.clientY / innerHeight];
    if (mouse) queue.push([mouse, m]);
    mouse = m; idle = 0;
  });
  canvas.addEventListener('pointerleave', () => mouse = null);
  canvas.addEventListener('pointerdown', e => burst(e.clientX / innerWidth, 1 - e.clientY / innerHeight));
  function burst(x, y) {
    for (let i = 0; i < 8; i++) {
      const a = i * .785, c = color(hue + i * 14).map(n => n * .5);
      splat([x, y], [x + Math.cos(a) * .02, y + Math.sin(a) * .02], [Math.cos(a) * 260, Math.sin(a) * 260], c, .0006);
    }
  }

  function frame(now) {
    const dt = last ? Math.min(.033, (now - last) / 1000) : .016;
    last = now; t += dt; idle += dt; hue += dt * 8;
    gl.disable(gl.BLEND);
    for (const [a, b] of queue.splice(0)) {
      const dx = b[0] - a[0], dy = b[1] - a[1], dist = Math.hypot(dx * asp, dy);
      hue += dist * 140;
      splat(a, b, [dx / px[0] * 14, dy / px[1] * 14], color(hue).map(n => n * Math.min(.5, dist * 9)), .0009);
    }
    if (idle > 2) for (let i = 0; i < 2; i++) {
      const q = s => [.5 + .34 * Math.cos(s * .9 + i * 3.14), .5 + .32 * Math.sin(s * 1.4 + i * 2)];
      const a = q(t - dt), b = q(t);
      splat(a, b, [(b[0] - a[0]) / px[0] * 9, (b[1] - a[1]) / px[1] * 9], color(hue + i * 110).map(n => n * dt * 3), .0012);
    }
    run(curlP, cur, { t: vel.a, px });
    run(vortP, vel.b, { t: cur, v: vel.a, px, dt }); vel.swap();
    run(divP, dv, { t: vel.a, px });
    for (let i = 0; i < 22; i++) { run(presP, pres.b, { t: pres.a, d: dv, px }); pres.swap(); }
    run(gradP, vel.b, { t: pres.a, v: vel.a, px }); vel.swap();
    run(advP, vel.b, { v: vel.a, s: vel.a, px, dt, keep: Math.exp(-.25 * dt) }); vel.swap();
    run(advP, dye.b, { v: vel.a, s: dye.a, px, dt, keep: Math.exp(-.9 * dt) }); dye.swap();
    run(moveP, part.b, { s: part.a, v: vel.a, px, dt, seed: Math.random() }); part.swap();

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    run(fillP, trail, { col: [0, 0, 0, 1 - Math.exp(-9 * dt)] });
    gl.blendFunc(gl.ONE, gl.ONE);
    run(dotP, trail, { s: part.a, tint: color(hue + 40), hot: color(hue - 60).map(n => n * .6 + .4), ps: Math.max(1, canvas.width / 1400) }, gl.POINTS, COUNT);
    gl.disable(gl.BLEND);
    run(brightP, bloom.a, { a: trail, b: dye.a });
    for (let i = 1; i <= 2; i++) {
      run(blurP, bloom.b, { t: bloom.a, d: [i / bloom.a.w, 0] }); bloom.swap();
      run(blurP, bloom.b, { t: bloom.a, d: [0, i / bloom.a.h] }); bloom.swap();
    }
    run(showP, null, { a: dye.a, b: trail, c: bloom.a });
    raf = requestAnimationFrame(frame);
  }

  function close() {
    cancelAnimationFrame(raf);
    removeEventListener('keydown', onKey, true);
    removeEventListener('resize', resize);
    if (document.fullscreenElement === host) document.exitFullscreen();
    host.remove();
    delete window.__zenSwirl;
    if (location.protocol === 'chrome-extension:') window.close();
  }
  function onKey(e) {
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey || e.altKey || (k !== 'escape' && k !== 'f')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (k === 'escape') close();
    if (k === 'f') document.fullscreenElement ? document.exitFullscreen() : host.requestFullscreen();
  }
  addEventListener('keydown', onKey, true);
  addEventListener('resize', resize);
  window.__zenSwirl = close;

  resize();
  for (let i = 0; i < 6; i++) burst(Math.random(), Math.random()), hue += 40;
  raf = requestAnimationFrame(frame);
})();
