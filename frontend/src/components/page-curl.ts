// Port of the supplied Reading Room HTML's 24-hinge curl engine. Keep its
// geometry, cosine easing, lighting and cast shadow together: a flat rotation
// does not reproduce the original page motion.
const STRIPS = 24;

export class PageCurl {
  private root: HTMLDivElement;
  private segments: HTMLDivElement[] = [];
  private faces: [HTMLDivElement, HTMLDivElement][] = [];
  private contents: [HTMLDivElement, HTMLDivElement][] = [];
  private shades: [HTMLElement, HTMLElement][] = [];
  private frame = 0;
  private observer: ResizeObserver;
  private width = 0;
  private host: HTMLDivElement;
  private cast: HTMLDivElement;
  progress = 0;

  constructor(host: HTMLDivElement, front: HTMLElement, back: HTMLElement, cast: HTMLDivElement) {
    this.host = host; this.cast = cast;
    // Clone already-rendered React nodes, never interpolate catalog text as HTML.
    this.root = document.createElement('div');
    this.root.className = 'reading-curl-segment reading-curl-root';
    let segment = this.root;
    for (let i = 0; i < STRIPS; i++) {
      this.segments.push(segment);
      const faces = [document.createElement('div'), document.createElement('div')] as [HTMLDivElement, HTMLDivElement];
      const contents = [document.createElement('div'), document.createElement('div')] as [HTMLDivElement, HTMLDivElement];
      const shades = [document.createElement('i'), document.createElement('i')] as [HTMLElement, HTMLElement];
      faces.forEach((face, side) => {
        face.className = `reading-curl-face${side ? ' reading-curl-back' : ''}`;
        contents[side].className = `reading-curl-content ${side ? 'reading-curl-content-back' : 'reading-curl-content-front'}`;
        const clone = (side ? back : front).cloneNode(true) as HTMLElement;
        clone.querySelectorAll('img').forEach(image => {
          const failed = () => { image.hidden = true; };
          image.addEventListener('error', failed, { once: true });
          if (image.complete && !image.naturalWidth) failed();
        });
        contents[side].append(clone);
        shades[side].className = 'reading-curl-shade';
        face.append(contents[side], shades[side]);
        if (i === STRIPS - 1) face.style.borderRadius = side ? '6px 0 0 6px' : '0 6px 6px 0';
        segment.append(face);
      });
      this.faces.push(faces); this.contents.push(contents); this.shades.push(shades);
      if (i < STRIPS - 1) {
        const child = document.createElement('div');
        child.className = 'reading-curl-segment';
        segment.append(child); segment = child;
      }
    }
    host.append(this.root);
    this.resize();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
  }

  private resize() {
    this.width = this.host.offsetWidth;
    const strip = this.width / STRIPS;
    this.host.style.setProperty('--curl-width', `${this.width}px`);
    this.host.style.setProperty('--curl-strip', `${strip}px`);
    this.contents.forEach(([front, back], i) => {
      front.style.left = `${-i * strip}px`;
      back.style.left = `${-(this.width - (i + 1) * strip)}px`;
    });
    this.paint(this.progress);
  }

  paint(t: number) {
    this.progress = t;
    const w = this.width, sw = w / STRIPS;
    const s = Math.sin(Math.PI * t), c = Math.sin(2 * Math.PI * t);
    const curve = c > 0 ? 55 * c : 75 * c;
    const angle = -180 * t, hinge = -curve / (STRIPS - 1), radians = Math.PI / 180;
    this.root.style.transform = `translate3d(0,${-w * .03 * s}px,${w * .2 * s}px) rotateX(${-4 * s}deg) rotateY(${angle}deg)`;
    let theta = angle, x = 0;
    const light: number[] = [];
    for (let i = 0; i < STRIPS; i++) {
      if (i) { this.segments[i].style.transform = `rotateY(${hinge}deg)`; theta += hinge; }
      x += sw * Math.cos(theta * radians);
      const frontVisible = Math.cos(theta * radians) >= 0;
      this.faces[i][0].style.display = frontVisible ? '' : 'none';
      this.faces[i][1].style.display = frontVisible ? 'none' : '';
      light.push(.5 * Math.pow(Math.abs(Math.sin(theta * radians)), 1.3));
    }
    const gradient = (i: number) => i <= 0 ? light[0] : i >= STRIPS ? light[STRIPS - 1] : (light[i - 1] + light[i]) / 2;
    for (let i = 0; i < STRIPS; i++) {
      const a = gradient(i), b = gradient(i + 1), color = 'rgba(29,16,6,';
      this.shades[i][0].style.background = `linear-gradient(90deg,${color}${a}),${color}${b}))`;
      this.shades[i][1].style.background = `linear-gradient(90deg,${color}${b}),${color}${a}))`;
    }
    const opacity = .36 * s, black = 'rgba(0,0,0,';
    this.cast.style.background = x >= 0
      ? `linear-gradient(90deg,transparent ${w}px,${black}${opacity * .35}) ${w + x * .6}px,${black}${opacity}) ${w + x}px,transparent ${w + x + w * .16}px)`
      : `linear-gradient(90deg,transparent ${w + x - w * .16}px,${black}${opacity}) ${w + x}px,${black}${opacity * .35}) ${w + x * .6}px,transparent ${w}px)`;
  }

  animateTo(end: number, duration: number, complete: () => void) {
    this.stop();
    const start = this.progress;
    let started: number | undefined;
    const tick = (now: number) => {
      started ??= now;
      const u = Math.min(1, Math.max(0, (now - started) / duration));
      this.paint(start + (end - start) * (1 - Math.cos(Math.PI * u)) / 2);
      if (u < 1) this.frame = requestAnimationFrame(tick);
      else { this.frame = 0; complete(); }
    };
    this.frame = requestAnimationFrame(tick);
  }

  stop() { cancelAnimationFrame(this.frame); this.frame = 0; }
  destroy() { this.stop(); this.observer.disconnect(); this.root.remove(); this.cast.style.background = ''; }
}
