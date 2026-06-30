/**
 * 坦克大战游戏核心逻辑
 */

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const scoreEl = document.getElementById('score');
const livesEl = document.getElementById('lives');
const levelEl = document.getElementById('level');
const startBtn = document.getElementById('startBtn');
const restartBtn = document.getElementById('restartBtn');
const messageEl = document.getElementById('message');

// 游戏配置
const TILE_SIZE = 40;
const COLS = canvas.width / TILE_SIZE;  // 20
const ROWS = canvas.height / TILE_SIZE; // 15

const DIRECTIONS = {
    UP: { x: 0, y: -1, angle: 0 },
    RIGHT: { x: 1, y: 0, angle: Math.PI / 2 },
    DOWN: { x: 0, y: 1, angle: Math.PI },
    LEFT: { x: -1, y: 0, angle: -Math.PI / 2 }
};

// 游戏状态
let gameState = {
    running: false,
    paused: false,
    score: 0,
    lives: 3,
    level: 1,
    player: null,
    enemies: [],
    bullets: [],
    walls: [],
    particles: [],
    keys: {},
    lastTime: 0
};

// 工具函数
function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function rectsIntersect(r1, r2) {
    return r1.x < r2.x + r2.width &&
           r1.x + r1.width > r2.x &&
           r1.y < r2.y + r2.height &&
           r1.y + r1.height > r2.y;
}

function normalizeAngle(angle) {
    return (angle + Math.PI * 2) % (Math.PI * 2);
}

// 粒子效果
class Particle {
    constructor(x, y, color, speed = 3, size = 3) {
        this.x = x;
        this.y = y;
        this.color = color;
        const angle = Math.random() * Math.PI * 2;
        this.vx = Math.cos(angle) * speed * Math.random();
        this.vy = Math.sin(angle) * speed * Math.random();
        this.size = size;
        this.life = 1.0;
        this.decay = 0.02 + Math.random() * 0.03;
    }

    update() {
        this.x += this.vx;
        this.y += this.vy;
        this.life -= this.decay;
        this.size *= 0.95;
    }

    draw(ctx) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, this.life);
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

function createExplosion(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
        gameState.particles.push(new Particle(x, y, color));
    }
}

// 子弹类
class Bullet {
    constructor(x, y, direction, owner) {
        this.x = x;
        this.y = y;
        this.width = 6;
        this.height = 6;
        this.direction = { ...direction };
        this.speed = 8;
        this.owner = owner; // 'player' 或 'enemy'
        this.active = true;
        this.color = owner === 'player' ? '#ffff00' : '#ff6b6b';
    }

    update() {
        this.x += this.direction.x * this.speed;
        this.y += this.direction.y * this.speed;

        // 出界检测
        if (this.x < 0 || this.x > canvas.width ||
            this.y < 0 || this.y > canvas.height) {
            this.active = false;
            return;
        }

        // 墙壁碰撞
        for (let wall of gameState.walls) {
            if (wall.destroyable && rectsIntersect(this, wall)) {
                this.active = false;
                wall.takeDamage();
                createExplosion(this.x, this.y, '#8b4513', 8);
                return;
            } else if (!wall.destroyable && rectsIntersect(this, wall)) {
                this.active = false;
                createExplosion(this.x, this.y, '#666', 5);
                return;
            }
        }

        // 敌方子弹击中玩家
        if (this.owner === 'enemy' && gameState.player && gameState.player.alive) {
            if (rectsIntersect(this, gameState.player.getBounds())) {
                this.active = false;
                gameState.player.hit();
                createExplosion(this.x, this.y, '#00ff88', 10);
                return;
            }
        }

        // 玩家子弹击中敌人
        if (this.owner === 'player') {
            for (let enemy of gameState.enemies) {
                if (enemy.alive && rectsIntersect(this, enemy.getBounds())) {
                    this.active = false;
                    enemy.hit();
                    createExplosion(this.x, this.y, '#ff6b6b', 12);
                    return;
                }
            }
        }
    }

    draw(ctx) {
        ctx.save();
        ctx.fillStyle = this.color;
        ctx.shadowBlur = 8;
        ctx.shadowColor = this.color;
        ctx.beginPath();
        ctx.arc(this.x + this.width / 2, this.y + this.height / 2, this.width / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
}

// 坦克基类
class Tank {
    constructor(x, y, color, size = 34) {
        this.x = x;
        this.y = y;
        this.width = size;
        this.height = size;
        this.color = color;
        this.direction = DIRECTIONS.UP;
        this.speed = 2;
        this.alive = true;
        this.lastShot = 0;
        this.shootCooldown = 600; // 毫秒
        this.barrelLength = size / 2 + 8;
    }

    getBounds() {
        return {
            x: this.x - this.width / 2,
            y: this.y - this.height / 2,
            width: this.width,
            height: this.height
        };
    }

    canMove(newX, newY) {
        const bounds = {
            x: newX - this.width / 2,
            y: newY - this.height / 2,
            width: this.width,
            height: this.height
        };

        // 边界检测
        if (bounds.x < 0 || bounds.x + bounds.width > canvas.width ||
            bounds.y < 0 || bounds.y + bounds.height > canvas.height) {
            return false;
        }

        // 墙壁碰撞
        for (let wall of gameState.walls) {
            if (rectsIntersect(bounds, wall)) {
                return false;
            }
        }

        return true;
    }

    move(direction) {
        if (!this.alive) return;

        this.direction = direction;
        const newX = this.x + direction.x * this.speed;
        const newY = this.y + direction.y * this.speed;

        if (this.canMove(newX, newY)) {
            this.x = newX;
            this.y = newY;
        }
    }

    shoot() {
        const now = Date.now();
        if (now - this.lastShot < this.shootCooldown || !this.alive) return;

        this.lastShot = now;
        const startX = this.x + this.direction.x * this.barrelLength;
        const startY = this.y + this.direction.y * this.barrelLength;
        const owner = this instanceof PlayerTank ? 'player' : 'enemy';
        gameState.bullets.push(new Bullet(startX - 3, startY - 3, this.direction, owner));
    }

    draw(ctx) {
        if (!this.alive) return;

        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(this.direction.angle);

        // 坦克阴影
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(-this.width / 2 + 3, -this.height / 2 + 3, this.width, this.height);

        // 坦克主体
        ctx.fillStyle = this.color;
        ctx.fillRect(-this.width / 2, -this.height / 2, this.width, this.height);

        // 坦克履带
        ctx.fillStyle = '#1a1a1a';
        ctx.fillRect(-this.width / 2, -this.height / 2, 6, this.height);
        ctx.fillRect(this.width / 2 - 6, -this.height / 2, 6, this.height);

        // 炮塔
        ctx.fillStyle = '#333';
        ctx.beginPath();
        ctx.arc(0, 0, this.width / 4, 0, Math.PI * 2);
        ctx.fill();

        // 炮管
        ctx.fillStyle = '#222';
        ctx.fillRect(0, -4, this.barrelLength, 8);

        ctx.restore();
    }
}

// 玩家坦克
class PlayerTank extends Tank {
    constructor(x, y) {
        super(x, y, '#00ff88', 34);
        this.speed = 3;
        this.shootCooldown = 350;
        this.invincible = false;
        this.invincibleTime = 0;
    }

    hit() {
        if (this.invincible) return;

        gameState.lives--;
        updateUI();
        createExplosion(this.x, this.y, '#00ff88', 20);

        if (gameState.lives <= 0) {
            this.alive = false;
            gameOver();
        } else {
            this.invincible = true;
            this.invincibleTime = Date.now();
            this.x = TILE_SIZE * 1.5;
            this.y = canvas.height - TILE_SIZE * 1.5;
            this.direction = DIRECTIONS.UP;
        }
    }

    update() {
        if (this.invincible && Date.now() - this.invincibleTime > 2000) {
            this.invincible = false;
        }
    }

    draw(ctx) {
        if (!this.alive) return;

        if (this.invincible && Math.floor(Date.now() / 100) % 2 === 0) {
            ctx.save();
            ctx.globalAlpha = 0.5;
        }

        super.draw(ctx);

        // 绘制护盾
        if (this.invincible) {
            ctx.strokeStyle = '#00ffff';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(this.x, this.y, this.width / 2 + 5, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }
    }
}

// 敌方坦克
class EnemyTank extends Tank {
    constructor(x, y, level = 1) {
        super(x, y, '#ff6b6b', 34);
        this.speed = 1.2 + level * 0.15;
        this.shootCooldown = Math.max(300, 1200 - level * 100);
        this.moveTimer = 0;
        this.moveDuration = randomInt(1000, 3000);
        this.changeDirectionTimer = 0;
        this.health = 1 + Math.floor(level / 3);
    }

    update() {
        if (!this.alive) return;

        const now = Date.now();
        this.changeDirectionTimer += 16;

        // 简单 AI：随机移动，偶尔朝玩家方向移动
        if (this.changeDirectionTimer > this.moveDuration) {
            this.changeDirectionTimer = 0;
            this.moveDuration = randomInt(1000, 3000);

            const directions = Object.values(DIRECTIONS);
            if (gameState.player && gameState.player.alive && Math.random() < 0.5) {
                // 尝试朝玩家移动
                const dx = gameState.player.x - this.x;
                const dy = gameState.player.y - this.y;
                if (Math.abs(dx) > Math.abs(dy)) {
                    this.direction = dx > 0 ? DIRECTIONS.RIGHT : DIRECTIONS.LEFT;
                } else {
                    this.direction = dy > 0 ? DIRECTIONS.DOWN : DIRECTIONS.UP;
                }
            } else {
                this.direction = directions[randomInt(0, directions.length - 1)];
            }
        }

        // 记录旧位置，碰撞后回退
        const oldX = this.x;
        const oldY = this.y;
        const newX = this.x + this.direction.x * this.speed;
        const newY = this.y + this.direction.y * this.speed;

        if (this.canMove(newX, newY)) {
            this.x = newX;
            this.y = newY;
        } else {
            // 撞墙时随机换方向
            const directions = Object.values(DIRECTIONS);
            this.direction = directions[randomInt(0, directions.length - 1)];
        }

        // 射击：看到玩家时射击
        if (gameState.player && gameState.player.alive && Math.random() < 0.03) {
            this.shoot();
        }
    }

    hit() {
        this.health--;
        if (this.health <= 0) {
            this.alive = false;
            gameState.score += 100;
            updateUI();
            createExplosion(this.x, this.y, '#ff6b6b', 18);
        } else {
            createExplosion(this.x, this.y, '#ffaa00', 6);
        }
    }
}

// 墙壁类
class Wall {
    constructor(col, row, type = 'brick') {
        this.x = col * TILE_SIZE;
        this.y = row * TILE_SIZE;
        this.width = TILE_SIZE;
        this.height = TILE_SIZE;
        this.type = type;
        this.destroyable = type === 'brick';
        this.health = type === 'brick' ? 1 : Infinity;
        this.alive = true;
    }

    takeDamage() {
        this.health--;
        if (this.health <= 0) {
            this.alive = false;
        }
    }

    draw(ctx) {
        if (!this.alive) return;

        if (this.type === 'brick') {
            ctx.fillStyle = '#8b4513';
            ctx.fillRect(this.x, this.y, this.width, this.height);
            ctx.strokeStyle = '#5d2f0d';
            ctx.lineWidth = 2;

            // 砖块纹理
            ctx.beginPath();
            ctx.moveTo(this.x, this.y + this.height / 2);
            ctx.lineTo(this.x + this.width, this.y + this.height / 2);
            ctx.moveTo(this.x + this.width / 2, this.y);
            ctx.lineTo(this.x + this.width / 2, this.y + this.height / 2);
            ctx.moveTo(this.x + this.width / 4, this.y + this.height / 2);
            ctx.lineTo(this.x + this.width / 4, this.y + this.height);
            ctx.moveTo(this.x + this.width * 3 / 4, this.y + this.height / 2);
            ctx.lineTo(this.x + this.width * 3 / 4, this.y + this.height);
            ctx.stroke();
        } else {
            ctx.fillStyle = '#555';
            ctx.fillRect(this.x, this.y, this.width, this.height);
            ctx.strokeStyle = '#333';
            ctx.lineWidth = 2;
            ctx.strokeRect(this.x, this.y, this.width, this.height);
        }
    }
}

// 生成地图
function generateMap(level) {
    gameState.walls = [];

    // 边界墙
    for (let c = 0; c < COLS; c++) {
        gameState.walls.push(new Wall(c, 0, 'steel'));
        gameState.walls.push(new Wall(c, ROWS - 1, 'steel'));
    }
    for (let r = 1; r < ROWS - 1; r++) {
        gameState.walls.push(new Wall(0, r, 'steel'));
        gameState.walls.push(new Wall(COLS - 1, r, 'steel'));
    }

    // 随机生成内部砖墙
    const wallCount = 30 + level * 5;
    let attempts = 0;
    let placed = 0;

    while (placed < wallCount && attempts < 500) {
        attempts++;
        const col = randomInt(2, COLS - 3);
        const row = randomInt(2, ROWS - 3);

        // 避开玩家和敌方出生区域
        if ((col < 5 && row > ROWS - 5) || // 玩家出生区
            (col > COLS - 5 && row < 5)) {   // 敌方出生区
            continue;
        }

        // 检查是否已存在墙
        const exists = gameState.walls.some(w =>
            Math.floor(w.x / TILE_SIZE) === col &&
            Math.floor(w.y / TILE_SIZE) === row
        );

        if (!exists) {
            gameState.walls.push(new Wall(col, row, Math.random() < 0.8 ? 'brick' : 'steel'));
            placed++;
        }
    }
}

// 生成敌人
function spawnEnemies(count) {
    gameState.enemies = [];
    for (let i = 0; i < count; i++) {
        let placed = false;
        let attempts = 0;
        while (!placed && attempts < 100) {
            attempts++;
            const col = randomInt(COLS - 5, COLS - 2);
            const row = randomInt(1, 4);
            const x = col * TILE_SIZE + TILE_SIZE / 2;
            const y = row * TILE_SIZE + TILE_SIZE / 2;

            const tempTank = new EnemyTank(x, y, gameState.level);
            if (tempTank.canMove(x, y)) {
                gameState.enemies.push(tempTank);
                placed = true;
            }
        }
    }
}

// 初始化游戏
function initGame() {
    gameState.score = 0;
    gameState.lives = 3;
    gameState.level = 1;
    gameState.bullets = [];
    gameState.particles = [];
    gameState.player = new PlayerTank(TILE_SIZE * 1.5, canvas.height - TILE_SIZE * 1.5);

    generateMap(gameState.level);
    spawnEnemies(3 + gameState.level);
    updateUI();
}

// 下一关
function nextLevel() {
    gameState.level++;
    gameState.bullets = [];
    gameState.particles = [];
    gameState.player.x = TILE_SIZE * 1.5;
    gameState.player.y = canvas.height - TILE_SIZE * 1.5;
    gameState.player.direction = DIRECTIONS.UP;
    gameState.player.alive = true;

    generateMap(gameState.level);
    spawnEnemies(3 + gameState.level);
    updateUI();
    showMessage(`第 ${gameState.level} 关！`);
}

// 更新 UI
function updateUI() {
    scoreEl.textContent = gameState.score;
    livesEl.textContent = gameState.lives;
    levelEl.textContent = gameState.level;
}

// 显示消息
function showMessage(text, duration = 2000) {
    messageEl.textContent = text;
    if (duration > 0) {
        setTimeout(() => {
            if (messageEl.textContent === text) {
                messageEl.textContent = '';
            }
        }, duration);
    }
}

// 游戏结束
function gameOver() {
    gameState.running = false;
    showMessage(`游戏结束！最终得分: ${gameState.score}`, 0);
    startBtn.style.display = 'none';
    restartBtn.style.display = 'inline-block';
}

// 处理输入
function handleInput() {
    if (!gameState.player || !gameState.player.alive) return;

    if (gameState.keys['w'] || gameState.keys['arrowup']) {
        gameState.player.move(DIRECTIONS.UP);
    }
    if (gameState.keys['s'] || gameState.keys['arrowdown']) {
        gameState.player.move(DIRECTIONS.DOWN);
    }
    if (gameState.keys['a'] || gameState.keys['arrowleft']) {
        gameState.player.move(DIRECTIONS.LEFT);
    }
    if (gameState.keys['d'] || gameState.keys['arrowright']) {
        gameState.player.move(DIRECTIONS.RIGHT);
    }
}

// 游戏主循环
function gameLoop(timestamp) {
    if (!gameState.running) return;

    const deltaTime = timestamp - gameState.lastTime;
    gameState.lastTime = timestamp;

    // 清空画布
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // 绘制网格背景
    ctx.strokeStyle = 'rgba(0, 255, 136, 0.05)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= canvas.width; x += TILE_SIZE) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
        ctx.stroke();
    }
    for (let y = 0; y <= canvas.height; y += TILE_SIZE) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(canvas.width, y);
        ctx.stroke();
    }

    // 处理输入
    handleInput();

    // 更新玩家
    if (gameState.player) {
        gameState.player.update();
        gameState.player.draw(ctx);
    }

    // 更新敌人
    gameState.enemies.forEach(enemy => {
        enemy.update();
        enemy.draw(ctx);
    });

    // 更新子弹
    gameState.bullets = gameState.bullets.filter(bullet => bullet.active);
    gameState.bullets.forEach(bullet => {
        bullet.update();
        bullet.draw(ctx);
    });

    // 更新墙壁
    gameState.walls = gameState.walls.filter(wall => wall.alive);
    gameState.walls.forEach(wall => wall.draw(ctx));

    // 更新粒子
    gameState.particles = gameState.particles.filter(p => p.life > 0);
    gameState.particles.forEach(p => {
        p.update();
        p.draw(ctx);
    });

    // 检查是否通关
    if (gameState.enemies.length === 0) {
        nextLevel();
    }

    requestAnimationFrame(gameLoop);
}

// 事件监听
window.addEventListener('keydown', (e) => {
    gameState.keys[e.key.toLowerCase()] = true;

    if (e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        if (gameState.running && gameState.player && gameState.player.alive) {
            gameState.player.shoot();
        }
    }
});

window.addEventListener('keyup', (e) => {
    gameState.keys[e.key.toLowerCase()] = false;
});

startBtn.addEventListener('click', () => {
    initGame();
    gameState.running = true;
    gameState.lastTime = performance.now();
    startBtn.style.display = 'none';
    restartBtn.style.display = 'inline-block';
    showMessage('游戏开始！消灭所有敌方坦克', 2000);
    requestAnimationFrame(gameLoop);
});

restartBtn.addEventListener('click', () => {
    initGame();
    gameState.running = true;
    gameState.lastTime = performance.now();
    showMessage('重新开始！', 1500);
    requestAnimationFrame(gameLoop);
});

// 初始画面
ctx.fillStyle = '#0d0d0d';
ctx.fillRect(0, 0, canvas.width, canvas.height);
ctx.fillStyle = '#00ff88';
ctx.font = '30px Microsoft YaHei';
ctx.textAlign = 'center';
ctx.fillText('点击"开始游戏"进入战斗', canvas.width / 2, canvas.height / 2);
