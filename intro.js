// Portada 3D: una bolsa de café que se abre, gira a la izquierda y suelta
// los granos. Todo depende de un único número, p (0 a 1), que sale del
// scroll: al subir, la animación va marcha atrás.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const COLORS = { rosa: '#e9e3d8', petroleo: '#4e5b3a', petroleoOscuro: '#5b3a24', espresso: '#2a1d15', grano: '#5b3a24' };
const BAG = { w: 2.1, h: 3.3, d: 1 };
const BEANS = 640;
const POUR = { from: 0.35, to: 0.86, flight: 0.09 }; // tramos de p

const { lerp, clamp, smoothstep } = THREE.MathUtils;
const step = (p, a, b) => smoothstep(p, a, b);

// Azar con semilla: el montón sale siempre igual.
function seeded(seed) {
    return () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// ---------------------------------------------------------------
// Bolsa
// ---------------------------------------------------------------

// Contorno de la bolsa visto desde arriba: un rectángulo redondeado.
// sx, sz: posición sobre los lados rectos; nx, nz: dirección en las esquinas.
function bagOutline() {
    const points = [];
    const side = (n, f) => { for (let i = 0; i < n; i++) points.push(f(i / n)); };
    const corner = (sx, sz, from) => side(5, (t) => {
        const a = from - t * Math.PI / 2;
        return { sx, sz, nx: Math.cos(a), nz: Math.sin(a) };
    });
    side(22, (t) => ({ sx: t * 2 - 1, sz: 1, nx: 0, nz: 1 }));
    corner(1, 1, Math.PI / 2);
    side(10, (t) => ({ sx: 1, sz: 1 - t * 2, nx: 1, nz: 0 }));
    corner(1, -1, 0);
    side(22, (t) => ({ sx: 1 - t * 2, sz: -1, nx: 0, nz: -1 }));
    corner(-1, -1, -Math.PI / 2);
    side(10, (t) => ({ sx: -1, sz: t * 2 - 1, nx: -1, nz: 0 }));
    corner(-1, 1, Math.PI);
    return points;
}

function createBagGeometry() {
    const outline = bagOutline();
    const cols = outline.length;
    const rows = 40;
    const positions = new Float32Array(((rows + 1) * cols + 1) * 3);
    const uvs = new Float32Array(((rows + 1) * cols + 1) * 2);
    const index = [];

    for (let i = 0; i <= rows; i++) {
        outline.forEach((o, j) => {
            const k = i * cols + j;
            const r = 0.2;
            uvs[k * 2] = (o.sx * (BAG.w / 2 - r) + o.nx * r) / BAG.w + 0.5;
            uvs[k * 2 + 1] = i / rows;
            if (i === rows) return;
            const next = i * cols + ((j + 1) % cols);
            index.push(k, next, k + cols, next, next + cols, k + cols);
        });
    }
    const center = (rows + 1) * cols;
    for (let j = 0; j < cols; j++) index.push(center, (j + 1) % cols, j);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(index);

    // open: 0 cerrada y plana por arriba, 1 con la boca abierta.
    const shape = (open) => {
        for (let i = 0; i <= rows; i++) {
            const v = i / rows;
            const foot = 1 - 0.07 * Math.pow(1 - Math.min(v / 0.06, 1), 2);
            const taper = step(v, 0.42, 1);
            const belly = Math.sin(Math.min(v / 0.8, 1) * Math.PI) * 0.16;
            const depth = lerp(lerp(BAG.d, 0.05, taper), lerp(BAG.d, BAG.d * 0.92, taper), open) * foot + belly * (1 - taper);
            const width = BAG.w * lerp(1 + 0.05 * taper, 1 - 0.07 * taper, open) * foot;
            const r = Math.min(0.2, depth * 0.48);
            outline.forEach((o, j) => {
                const k = (i * cols + j) * 3;
                let x = o.sx * (width / 2 - r) + o.nx * r;
                let z = o.sz * (depth / 2 - r) + o.nz * r;
                // Los laterales se pliegan hacia dentro al cerrar.
                if (o.nz === 0) x -= o.nx * (1 - Math.abs(o.sz)) * lerp(0.05, 0.3, taper * (1 - open));
                // Arrugas suaves del papel.
                const crease = Math.sin(x * 7 + v * 11) * Math.sin(v * 17 - x * 3) * 0.016
                    + Math.sin(x * 15 + v * 3) * 0.018 * taper * (1 - open * 0.5);
                // Cerrada, las dos caras se arrugan juntas para no cruzarse.
                z += crease * lerp(o.nz || 0.3, 1, taper * (1 - open));
                positions[k] = x;
                positions[k + 1] = (v - 0.5) * BAG.h + (i === rows ? Math.sin(x * 5) * 0.012 * open : 0);
                positions[k + 2] = z;
            });
        }
        positions.set([0, -BAG.h / 2 + 0.05, 0], center * 3);
        geometry.attributes.position.needsUpdate = true;
        geometry.computeVertexNormals();
    };

    shape(0);
    return { geometry, shape };
}

// Etiqueta impresa en la cara delantera.
function createLabelTexture() {
    const W = 1024;
    const H = Math.round(W * BAG.h / BAG.w);
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext('2d');
    c.fillStyle = COLORS.petroleo;
    c.fillRect(0, 0, W, H);

    // Válvula
    c.fillStyle = COLORS.petroleoOscuro;
    c.beginPath(); c.arc(W / 2, H * 0.2, 40, 0, Math.PI * 2); c.fill();
    c.fillStyle = COLORS.petroleo;
    [[-14, 0], [14, 0], [0, -14], [0, 14]].forEach(([x, y]) => {
        c.beginPath(); c.arc(W / 2 + x, H * 0.2 + y, 5, 0, Math.PI * 2); c.fill();
    });

    // Nombre
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    c.fillStyle = COLORS.rosa;
    const fit = (text, width) => {
        c.font = '600 200px "Cormorant Garamond", serif';
        c.font = `600 ${200 * width / c.measureText(text).width}px "Cormorant Garamond", serif`;
    };
    fit('Coffe', W * 0.76);
    c.fillText('Coffe', W / 2, H * 0.46);
    fit('Break', W * 0.76);
    c.fillText('Break', W / 2, H * 0.635);

    // Grano
    c.save();
    c.translate(W / 2, H * 0.755);
    c.rotate(-0.5);
    c.beginPath(); c.ellipse(0, 0, 92, 64, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = COLORS.petroleo;
    c.lineWidth = 13;
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(-96, 6); c.bezierCurveTo(-30, -34, 30, 34, 96, -6); c.stroke();
    c.restore();

    c.font = '500 50px "IBM Plex Sans", sans-serif';
    c.fillText('Café de especialidad', W / 2, H * 0.89);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
}

function createBag() {
    const group = new THREE.Group();
    const { geometry, shape } = createBagGeometry();

    const outside = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: createLabelTexture(), roughness: 0.5 }));
    outside.castShadow = true;
    const inside = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: '#a9b293', roughness: 0.45, metalness: 0.35, side: THREE.BackSide }));

    // Tira superior: gira sobre su esquina izquierda y cae.
    const stripGeometry = new THREE.BoxGeometry(BAG.w * 1.05, 0.3, 0.05, 1, 14, 1);
    const sp = stripGeometry.attributes.position;
    for (let i = 0; i < sp.count; i++) {
        const ridge = Math.round((sp.getY(i) / 0.3 + 0.5) * 14) % 2;
        sp.setZ(i, Math.sign(sp.getZ(i)) * (0.022 + ridge * 0.014));
    }
    stripGeometry.translate(BAG.w * 0.525, 0.15, 0);
    stripGeometry.computeVertexNormals();
    const strip = new THREE.Mesh(stripGeometry, new THREE.MeshStandardMaterial({ color: COLORS.petroleoOscuro, roughness: 0.5 }));
    strip.castShadow = true;

    group.add(outside, inside, strip);
    return { group, strip, shape, open: 0 };
}

// ---------------------------------------------------------------
// Granos
// ---------------------------------------------------------------
function createBeanGeometry() {
    // Más vértices cerca del surco (0 grados) que en el lomo.
    const around = [0, 6, 13, 24, 48, 80, 115, 150, 180, 210, 245, 280, 312, 336, 347, 354];
    const rings = 14;
    const positions = [];
    const colors = [];
    const index = [];
    for (let i = 0; i <= rings; i++) {
        const t = (i / rings) * Math.PI;
        const s = Math.sin(t);
        const x = -Math.cos(t);
        const bend = Math.sin(x * Math.PI) * 0.07;
        around.forEach((deg) => {
            const a = deg * Math.PI / 180;
            let y = Math.sin(a) * s * 0.74;
            let z = Math.cos(a) * s * 0.62;
            if (z > 0) z *= 0.6; // cara plana
            const near = deg <= 24 || deg >= 336;
            const groove = near ? Math.exp(-Math.pow(Math.sin(a) / 0.14, 2)) * Math.min(s * 1.5, 1) : 0;
            z -= groove * 0.17;
            if (near) y += bend * s;
            positions.push(x * 0.235, y * 0.235, z * 0.235);
            const shade = 1 - groove * 0.72;
            colors.push(shade, shade, shade);
        });
    }
    const n = around.length;
    for (let i = 0; i < rings; i++) {
        for (let j = 0; j < n; j++) {
            const a = i * n + j;
            const b = i * n + ((j + 1) % n);
            index.push(a, a + n, b, b, a + n, b + n);
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
}

// ---------------------------------------------------------------
// Movimiento
// ---------------------------------------------------------------
function poseBag(group, p, view) {
    const turn = step(p, 0.17, 0.42);
    const pouring = step(p, POUR.from, POUR.from + 0.06) * (1 - step(p, POUR.to, POUR.to + 0.06));
    const shake = Math.sin(p * 150) * 0.035 * pouring;
    group.position.set(
        lerp(0, 0.95, turn) + Math.sin(p * 16) * 0.12 * pouring,
        lerp(view.h * 0.075, view.h / 2 - 1.75, turn),
        lerp(0, -0.1, turn),
    );
    group.rotation.set(lerp(0.04, 0.22, turn), lerp(-0.22, 0.5, turn), turn * 1.9 + step(p, 0.42, 0.9) * 0.36 + shake);
    group.scale.setScalar(lerp(1.2, 0.95, turn));
}

// Reparte los granos en un montón: cada uno cae en el hueco más bajo
// de varios sitios al azar, y sube la altura de esa zona.
function planBeans(view, floorY) {
    const random = seeded(7);
    const gauss = () => (random() + random() + random() - 1.5) / 1.5;
    const halfW = view.w / 2 + 0.35;
    const zMin = -1.1;
    const zMax = 1.25;
    const cell = 0.12;
    const cols = Math.ceil((halfW * 2) / cell);
    const rows = Math.ceil((zMax - zMin) / cell);
    const heights = new Float32Array(cols * rows);
    const around = (x, z, visit) => {
        const cx = Math.floor((x + halfW) / cell);
        const cz = Math.floor((z - zMin) / cell);
        for (let i = -1; i <= 1; i++) {
            for (let j = -1; j <= 1; j++) {
                const a = cx + i;
                const b = cz + j;
                if (a >= 0 && a < cols && b >= 0 && b < rows) visit(b * cols + a);
            }
        }
    };

    const probe = new THREE.Object3D();
    const axis = new THREE.Vector3();
    return Array.from({ length: BEANS }, (_, i) => {
        const order = i / BEANS;
        const emit = lerp(POUR.from, POUR.to, order);
        poseBag(probe, emit, view);
        probe.updateMatrix();
        const from = new THREE.Vector3(gauss() * 0.55, BAG.h / 2 - 0.3, gauss() * 0.25).applyMatrix4(probe.matrix);

        let best = null;
        for (let k = 0; k < 5; k++) {
            const x = clamp(from.x * (1 - order) + gauss() * lerp(1.2, halfW * 1.5, order), -halfW, halfW);
            const z = lerp(zMin, zMax, random());
            let sum = 0;
            let count = 0;
            around(x, z, (c) => { sum += heights[c]; count++; });
            const y = sum / count;
            if (!best || y < best.y) best = { x, y, z };
        }
        around(best.x, best.z, (c) => { heights[c] = Math.max(heights[c], best.y + 0.1 + random() * 0.05); });

        const rest = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(random() * Math.PI * 2, random() * Math.PI * 2, (random() - 0.5) * 0.9, 'YZX'));
        axis.set(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
        return {
            emit,
            from,
            to: new THREE.Vector3(best.x, floorY + 0.1 + best.y, best.z),
            rest,
            axis: axis.clone(),
            spin: 4 + random() * 7,
            lift: 0.1 + random() * 0.5,
            size: 0.88 + random() * 0.26,
            tone: 0.72 + random() * 0.5,
        };
    });
}

// ---------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------
export async function start(section, stage, canvas) {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still) section.classList.add('is-static');

    // La etiqueta se dibuja con las fuentes de la web.
    await Promise.allSettled([document.fonts.load('600 80px "Cormorant Garamond"'), document.fonts.load('600 40px "IBM Plex Sans"')]);

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.55;
    pmrem.dispose();

    const sun = new THREE.DirectionalLight('#fff3ea', 2.4);
    sun.position.set(-3.5, 7, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -4.5, right: 4.5, top: 5.5, bottom: -5.5, near: 0.5, far: 20 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 14), new THREE.ShadowMaterial({ color: COLORS.espresso, opacity: 0.22 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const bag = createBag();
    scene.add(bag.group);

    const beans = new THREE.InstancedMesh(
        createBeanGeometry(),
        new THREE.MeshStandardMaterial({ color: COLORS.grano, roughness: 0.42, vertexColors: true }),
        BEANS,
    );
    beans.castShadow = true;
    beans.receiveShadow = true;
    beans.frustumCulled = false;
    scene.add(beans);

    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 60);
    const view = { w: 0, h: 0 };
    let plan = [];

    function resize() {
        const width = stage.clientWidth;
        const height = stage.clientHeight;
        if (!width || !height) return; // la pantalla Inicio está oculta
        renderer.setSize(width, height, false);
        const aspect = width / height;
        // Siempre caben la bolsa a lo ancho y el recorrido a lo alto.
        view.h = Math.max(7.4, 3.35 / aspect);
        view.w = view.h * aspect;
        const distance = view.h / 2 / Math.tan(THREE.MathUtils.degToRad(14));
        camera.aspect = aspect;
        camera.position.set(0, 1.3, distance);
        camera.lookAt(0, 0, 0);
        camera.updateProjectionMatrix();
        floor.position.y = -view.h / 2 - 0.08;
        plan = planBeans(view, floor.position.y);
        const tint = new THREE.Color();
        plan.forEach((b, i) => beans.setColorAt(i, tint.setScalar(b.tone)));
        beans.instanceColor.needsUpdate = true;
        dirty = true;
    }

    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    const scale = new THREE.Vector3();

    function pose(p, time) {
        poseBag(bag.group, p, view);
        const calm = still ? 0 : 1 - step(p, 0, 0.1);
        bag.group.position.y += Math.sin(time * 1.4) * 0.05 * calm;
        bag.group.rotation.y += Math.sin(time * 0.8) * 0.16 * calm;

        const open = step(p, 0.09, 0.22);
        if (open !== bag.open) {
            bag.shape(open);
            bag.open = open;
        }

        floor.material.opacity = 0.22 * step(p, 0.3, 0.45);

        const tear = step(p, 0.03, 0.15);
        const fall = Math.max(0, (p - 0.11) / 0.13);
        bag.strip.position.set(-BAG.w * 0.525 - fall * 0.8, BAG.h / 2 - fall * fall * 8, fall * 0.8);
        bag.strip.rotation.set(fall * 2, 0, tear * 2.3 + fall);
        bag.strip.visible = fall < 1.2;

        plan.forEach((b, i) => {
            const u = clamp((p - b.emit) / POUR.flight, 0, 1);
            if (u === 0) {
                scale.setScalar(0);
            } else {
                scale.setScalar(b.size * Math.min(u * 14, 1));
                position.set(
                    lerp(b.from.x, b.to.x, u) - Math.sin(u * Math.PI) * 0.22,
                    b.from.y + b.lift * u + (b.to.y - b.from.y - b.lift) * u * u,
                    lerp(b.from.z, b.to.z, u),
                );
                rotation.setFromAxisAngle(b.axis, (1 - u) * b.spin).multiply(b.rest);
            }
            beans.setMatrixAt(i, matrix.compose(position, rotation, scale));
        });
        beans.instanceMatrix.needsUpdate = true;
    }

    function readScroll() {
        if (still) return 0;
        const travel = section.offsetHeight - stage.offsetHeight;
        return travel > 0 ? clamp(-section.getBoundingClientRect().top / travel, 0, 1) : 0;
    }

    let dirty = true;
    let visible = true;
    let current = null;
    let last = 0;

    function frame(now) {
        const dt = Math.min((now - last) / 1000, 0.1);
        last = now;
        if (!visible || !view.w) return;
        const target = readScroll();
        if (current === null) current = target;
        const gap = target - current;
        current = Math.abs(gap) < 0.0004 ? target : current + gap * (1 - Math.exp(-dt * 9));
        const floating = !still && current < 0.1;
        if (!dirty && !floating && gap === 0) return;
        dirty = false;
        section.style.setProperty('--p', current.toFixed(4));
        pose(current, now / 1000);
        renderer.render(scene, camera);
    }

    new ResizeObserver(resize).observe(stage);
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; dirty = true; }).observe(stage);
    resize();
    renderer.setAnimationLoop(frame);
}
