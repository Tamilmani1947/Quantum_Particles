// Global variables
let scene, camera, renderer, composer, particles, geometry, material, bloomPass;
let positionsArray; 

// Mouse interaction variables
const mouse = new THREE.Vector2();
const raycaster = new THREE.Raycaster();
const mousePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
let mouseTarget = new THREE.Vector3();

let currentRepulsionCenter = new THREE.Vector3();
let currentRepulsionStrength = 0;
let hasUserInteracted = false;

const container = document.getElementById('canvas-container');

// Configuration
const MAX = 28000;              // Number of particles
const PARTICLE_SIZE = 0.03;     // Size of dots
const PARTICLE_COLOR = 0xFFFFFF;// Pure White
const FLOW_STRENGTH = 0.0015;   // Speed of noise movement
const NOISE_SCALE = 0.15;       // Scale of noise patterns
const REPULSION_STRENGTH = 0.01;// Strength of mouse push (Low Depth)
const AFTERIMAGE_DAMP = 0.65;   // Trails
const BLOOM_STRENGTH = 2.5;     // Glow intensity
const WORLD_RANGE = 24;         // Size of the particle box
const INNER_RADIUS = 6.0;       // Mouse interaction radius

// Zoom Settings
const ZOOM_SPEED = 0.005;
const MIN_ZOOM = 2.0;
const MAX_ZOOM = 40.0;

// === PERLIN NOISE IMPLEMENTATION ===
const PerlinNoise = (function() {
    const grad3 = [[1,1,0],[-1,1,0],[1,-1,0],[-1,-1,0],[1,0,1],[-1,0,1],[1,0,-1],[-1,0,-1],[0,1,1],[0,-1,1],[0,1,-1],[0,-1,-1]];
    const p = new Array(512);
    const permutation = new Array(256);
    function init(s) {
        for (let i=0; i<256; i++) { permutation[i] = i; }
        for (let i=0; i<256; i++) {
            const j = Math.floor(i * Math.random()); 
            [permutation[i], permutation[j]] = [permutation[j], permutation[i]];
        }
        for(let i=0; i<512; i++) { p[i] = permutation[i & 255]; }
    }
    init(1); 
    function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
    function lerp(a, b, t) { return a + t * (b - a); }
    function dot(g, x, y, z) { return g[0] * x + g[1] * y + g[2] * z; }
    function noise3d(x, y, z) {
        let X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
        x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
        let u = fade(x), v = fade(y), w = fade(z);    
        let A = p[X]+Y, AA = p[A]+Z, AB = p[A+1]+Z,       
            B = p[X+1]+Y, BA = p[B]+Z, BB = p[B+1]+Z; 
        let res = lerp(
            lerp(lerp(dot(grad3[p[AA] % 12], x, y, z), dot(grad3[p[BA] % 12], x-1, y, z), u),
                 lerp(dot(grad3[p[AB] % 12], x, y-1, z), dot(grad3[p[BB] % 12], x-1, y-1, z), u), v),
            lerp(lerp(dot(grad3[p[AA+1] % 12], x, y, z-1), dot(grad3[p[BA+1] % 12], x-1, y, z-1), u),
                 lerp(dot(grad3[p[AB+1] % 12], x, y-1, z-1), dot(grad3[p[BB+1] % 12], x-1, y-1, z-1), u), v), w);              
        return res;
    }
    return { noise3d };
})();

function makeCircleTexture() {
    const size = 64;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    const gradient = ctx.createRadialGradient(
        size / 2, size / 2, 0,
        size / 2, size / 2, size / 2
    );
    gradient.addColorStop(0, "rgba(255, 255, 255, 1)"); 
    gradient.addColorStop(1, "rgba(255, 255, 255, 0)"); 
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    return new THREE.CanvasTexture(canvas);
}

function sampleVectorField(x, y, z) {
    return new THREE.Vector3(
        PerlinNoise.noise3d(y, z, x),
        PerlinNoise.noise3d(z, x, y),
        PerlinNoise.noise3d(x, y, z)
    );
}

function curlNoise(x, y, z) {
    const E = 0.0001; 
    const fx1 = sampleVectorField(x + E, y, z);
    const fx2 = sampleVectorField(x - E, y, z);
    const fy1 = sampleVectorField(x, y + E, z);
    const fy2 = sampleVectorField(x, y - E, z);
    const fz1 = sampleVectorField(x, y, z + E);
    const fz2 = sampleVectorField(x, y, z - E);
    
    const curlX = (fy1.z - fy2.z - (fz1.y - fz2.y)) / (2 * E);
    const curlY = (fz1.x - fz2.x - (fx1.z - fx2.z)) / (2 * E);
    const curlZ = (fx1.y - fx2.y - (fy1.x - fy2.x)) / (2 * E);
    
    return new THREE.Vector3(curlX, curlY, curlZ);
}

function setupParticleSystem() {
    geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(MAX * 3);
    
    for (let i = 0; i < MAX; i++) {
        positions[i * 3 + 0] = THREE.MathUtils.randFloatSpread(WORLD_RANGE); 
        positions[i * 3 + 1] = THREE.MathUtils.randFloatSpread(WORLD_RANGE); 
        positions[i * 3 + 2] = THREE.MathUtils.randFloatSpread(WORLD_RANGE); 
    }
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    positionsArray = geometry.attributes.position.array;          
    
    const particleTexture = makeCircleTexture();
    material = new THREE.PointsMaterial({
        color: PARTICLE_COLOR, 
        size: PARTICLE_SIZE,      
        map: particleTexture, 
        blending: THREE.AdditiveBlending, 
        transparent: true,
        depthWrite: false, 
        sizeAttenuation: true
    });
    particles = new THREE.Points(geometry, material);
    scene.add(particles);
}

function onMouseMove(event) {
    mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
    hasUserInteracted = true;
}

function onTouchMove(event) {
    if (event.touches.length > 0) {
        mouse.x = (event.touches[0].clientX / window.innerWidth) * 2 - 1;
        mouse.y = -(event.touches[0].clientY / window.innerHeight) * 2 + 1;
        hasUserInteracted = true;
    }
}

function onMouseWheel(event) {
    camera.position.z += event.deltaY * ZOOM_SPEED;
    camera.position.z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, camera.position.z));
}

function initThree() {
    scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x000000, 1, 50); 

    camera = new THREE.PerspectiveCamera(75, aspect = window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 0, 5); 

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    container.appendChild(renderer.domElement);
    
    setupParticleSystem(); 

    composer = new THREE.EffectComposer(renderer);
    composer.addPass(new THREE.RenderPass(scene, camera));

    bloomPass = new THREE.UnrealBloomPass(
        new THREE.Vector2(window.innerWidth, window.innerHeight),
        BLOOM_STRENGTH, 0.8, 0.0
    );
    composer.addPass(bloomPass);

    const afterimagePass = new THREE.AfterimagePass();
    afterimagePass.uniforms["damp"].value = AFTERIMAGE_DAMP;
    composer.addPass(afterimagePass);

    window.addEventListener('resize', onWindowResize);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('wheel', onMouseWheel);
}

function animate() {
    requestAnimationFrame(animate);

    raycaster.setFromCamera(mouse, camera);
    raycaster.ray.intersectPlane(mousePlane, mouseTarget);

    if (hasUserInteracted) {
         currentRepulsionCenter.lerp(mouseTarget, 0.1); 
         currentRepulsionStrength += (REPULSION_STRENGTH - currentRepulsionStrength) * 0.1;
    } else {
         currentRepulsionStrength += (0 - currentRepulsionStrength) * 0.05;
    }

    const pos = geometry.attributes.position;

    for (let i = 0; i < MAX; i++) {
        const index = i * 3;
        const x = positionsArray[index];
        const y = positionsArray[index + 1];
        const z = positionsArray[index + 2];

        const p = new THREE.Vector3(x, y, z);
        
        const flow = curlNoise(p.x * NOISE_SCALE, p.y * NOISE_SCALE, p.z * NOISE_SCALE);
        flow.multiplyScalar(FLOW_STRENGTH);
        flow.z *= 0.2; 

        const dx = x - currentRepulsionCenter.x;
        const dy = y - currentRepulsionCenter.y;
        const dist2D = Math.sqrt(dx * dx + dy * dy);

        if (dist2D < INNER_RADIUS && currentRepulsionStrength > 0.0001) {
            const f = (1 - dist2D / INNER_RADIUS);
            const force = f * f * currentRepulsionStrength;
            if (dist2D > 0.001) {
                flow.x += (dx / dist2D) * force;
                flow.y += (dy / dist2D) * force;
            }
        }
        
        positionsArray[index] += flow.x;
        positionsArray[index + 1] += flow.y;
        positionsArray[index + 2] += flow.z;

        if (p.length() > 2 * WORLD_RANGE) {
            positionsArray[index] = THREE.MathUtils.randFloatSpread(WORLD_RANGE);
            positionsArray[index + 1] = THREE.MathUtils.randFloatSpread(WORLD_RANGE);
            positionsArray[index + 2] = THREE.MathUtils.randFloatSpread(WORLD_RANGE);
        }
    }
    
    pos.needsUpdate = true;

    scene.rotation.y += 0.0003;
    scene.rotation.x += 0.0001;

    composer.render(); 
}

function onWindowResize() {
    if (!camera || !renderer || !composer) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight); 
    if (bloomPass) {
        bloomPass.setSize(window.innerWidth, window.innerHeight); 
    }
}

initThree();
animate();