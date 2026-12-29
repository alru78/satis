/* Satis core for satis.ruxit.tech, compiled to WebAssembly with FTLC,
   the Faster Than Light Compiler (https://rysana.com/ftlc).

   1. Satdate D@B (same as ruxit.tech/satdate): D = whole days since the Bitcoin genesis block
      (2009-01-03 = day 0), B = Swatch .beats (1000 per day, from midnight Biel Mean Time = UTC+1).
   2. The constellation: stars drift slowly; stars that come close link up (projects and people
      finding each other). Every few seconds a zap jumps along the links: a sat passed on.
   The page only draws what this module computes. */

#define EXPORT(n) __attribute__((export_name(n)))

static const long long GENESIS = 14247;          /* 2009-01-03 as days since 1970-01-01 */
static const long long DAY_MS = 86400000, BMT = 3600000;

EXPORT("sd_day")  int sd_day(double ms)  { long long t = (long long)ms + BMT; return (int)(t / DAY_MS - GENESIS); }
EXPORT("sd_beat") int sd_beat(double ms) { long long t = (long long)ms + BMT; return (int)((t % DAY_MS) / 86400); }

/* ---------- constellation ---------- */
#define MAXS 240
#define MAXL 900
#define MAXN 6                                     /* neighbours remembered per star */
#define ZMAX 8                                     /* stars on one zap path */
#define ZSUB 5                                     /* jagged points per zap segment */

typedef struct { float x, y, vx, vy, r, tw; } Star;
static Star st[MAXS];
static int ns;
static float sout[MAXS * 4];                       /* per star: x y radius brightness */
static float lout[MAXL * 5];                       /* per link: x0 y0 x1 y1 alpha */
static float zout[2 + ZMAX * ZSUB * 2 + 2];        /* npoints, alpha, then x y ... */
static int nb[MAXS][MAXN], nbc[MAXS];
static unsigned int rng = 0x5a7155;
static double clock_s, next_zap = 3.0, zap_t = -1.0;
static int zpath[ZMAX], zlen;

static float rnd(void) { rng ^= rng << 13; rng ^= rng >> 17; rng ^= rng << 5; return (rng & 0xffffff) / 16777216.0f; }
static float fsqrt(float v) { if (v <= 0) return 0; float g = v > 1 ? v : 1; for (int i = 0; i < 12; i++) g = 0.5f * (g + v / g); return g; }

EXPORT("cf_init") float *cf_init(int n, unsigned int seed, float w, float h) {
    ns = n < 2 ? 2 : n > MAXS ? MAXS : n;
    rng = seed ? seed : 0x5a7155;
    for (int i = 0; i < ns; i++) {
        Star *s = &st[i];
        s->x = rnd() * w; s->y = rnd() * h;
        float a = rnd() * 6.2831853f, sp = 4.0f + rnd() * 10.0f;          /* px per second */
        /* cheap sin/cos via a rotating unit vector */
        float c = 1, d = 0, k = a / 64.0f;
        for (int j = 0; j < 64; j++) { float c2 = c - d * k, d2 = d + c * k; c = c2; d = d2; }
        float m = fsqrt(c * c + d * d); s->vx = c / m * sp; s->vy = d / m * sp;
        s->r = 0.6f + rnd() * rnd() * 2.2f;
        s->tw = rnd() * 6.2831853f;
    }
    return sout;
}
EXPORT("cf_links") float *cf_links(void) { return lout; }
EXPORT("cf_zap")   float *cf_zap(void)   { return zout; }

static void start_zap(void) {
    int tries = 0, s0;
    do { s0 = (int)(rnd() * ns); } while (nbc[s0] == 0 && ++tries < 40);
    if (nbc[s0] == 0) { zlen = 0; return; }
    zpath[0] = s0; zlen = 1;
    while (zlen < ZMAX) {
        int cur = zpath[zlen - 1], pick = -1;
        for (int t = 0; t < 6 && pick < 0; t++) {
            int c = nb[cur][(int)(rnd() * nbc[cur])], seen = 0;
            for (int j = 0; j < zlen; j++) if (zpath[j] == c) seen = 1;
            if (!seen) pick = c;
        }
        if (pick < 0) break;
        zpath[zlen++] = pick;
    }
    if (zlen < 3) { zlen = 0; return; }
    zap_t = 0;
}

/* returns the number of links; star, link and zap buffers are filled */
EXPORT("cf_step") int cf_step(double dt, float w, float h) {
    if (dt > 0.1) dt = 0.1;
    clock_s += dt;
    float link = (w < h ? w : h) * 0.16f; if (link < 90) link = 90; if (link > 170) link = 170;
    for (int i = 0; i < ns; i++) {
        Star *s = &st[i];
        s->x += s->vx * (float)dt; s->y += s->vy * (float)dt;
        if (s->x < -20) s->x += w + 40; if (s->x > w + 20) s->x -= w + 40;
        if (s->y < -20) s->y += h + 40; if (s->y > h + 20) s->y -= h + 40;
        s->tw += (float)dt * (0.6f + s->r * 0.4f);
        float t = s->tw; while (t > 6.2831853f) t -= 6.2831853f;
        float tri = t < 3.1415927f ? t / 3.1415927f : 2.0f - t / 3.1415927f;   /* 0..1..0 twinkle */
        sout[i * 4] = s->x; sout[i * 4 + 1] = s->y; sout[i * 4 + 2] = s->r;
        sout[i * 4 + 3] = 0.35f + 0.65f * tri * tri * (3 - 2 * tri);
        nbc[i] = 0;
    }
    int nl = 0;
    for (int i = 0; i < ns; i++) for (int j = i + 1; j < ns; j++) {
        float dx = st[i].x - st[j].x, dy = st[i].y - st[j].y, d2 = dx * dx + dy * dy;
        if (d2 > link * link) continue;
        float a = 1.0f - fsqrt(d2) / link;
        if (nl < MAXL) {
            float *o = &lout[nl * 5]; o[0] = st[i].x; o[1] = st[i].y; o[2] = st[j].x; o[3] = st[j].y; o[4] = a * a * 0.55f; nl++;
        }
        if (nbc[i] < MAXN) nb[i][nbc[i]++] = j;
        if (nbc[j] < MAXN) nb[j][nbc[j]++] = i;
    }
    /* zap: travels the path in 1.1 s, then fades for 0.5 s; a new one every 5-11 s */
    zout[0] = 0; zout[1] = 0;
    if (zap_t < 0 && clock_s >= next_zap) start_zap();
    if (zap_t >= 0 && zlen >= 2) {
        zap_t += dt;
        double run = 1.1, fade = 0.5;
        if (zap_t > run + fade) { zap_t = -1; next_zap = clock_s + 5.0 + rnd() * 6.0; return nl; }
        float head = (float)(zap_t / run); if (head > 1) head = 1;
        float segs = head * (zlen - 1);
        int np = 0;
        zout[2] = st[zpath[0]].x; zout[3] = st[zpath[0]].y; np = 1;
        for (int k = 0; k < zlen - 1 && k < segs; k++) {
            Star *a = &st[zpath[k]], *b = &st[zpath[k + 1]];
            float part = segs - k; if (part > 1) part = 1;
            float dx = b->x - a->x, dy = b->y - a->y, len = fsqrt(dx * dx + dy * dy) + 0.001f;
            float px = -dy / len, py = dx / len;
            for (int q = 1; q <= ZSUB; q++) {
                float f = (float)q / ZSUB; if (f > part) f = part;
                float jit = (q == ZSUB && part >= 1) ? 0 : (rnd() - 0.5f) * len * 0.22f;
                zout[2 + np * 2] = a->x + dx * f + px * jit; zout[3 + np * 2] = a->y + dy * f + py * jit; np++;
                if (f >= part) break;
            }
        }
        zout[0] = (float)np;
        zout[1] = zap_t <= run ? 1.0f : (float)(1.0 - (zap_t - run) / fade);
    }
    return nl;
}

int main(void) { return 0; }
