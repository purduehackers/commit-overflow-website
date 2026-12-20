// The landing page's wind, tuned with the dev animation panel (src/components/dev).
export type WindSettings = Record<string, number>;

export const WIND: WindSettings = {
    // When gusts happen: 0 automatic only, 1 on click only, 2 both.
    windMode: 2,
    autoEvery: 19, // seconds between automatic gusts (±25%)
    autoDist: 0.75, // how far an automatic gust carries, in screen widths
    clickDist: 0.6, // how far a click gust carries, in screen widths
    // Each gust is a few ribbons of pixel wind.
    ribbons: 3,
    spread: 9, // pixels between ribbons
    life: 1.3, // seconds a ribbon keeps moving
    weave: 12, // pixels up and down
    weaveFreq: 1.9, // weaves per second
    curls: 2, // loops per ribbon
    curlSize: 12, // loop radius in pixels
    trail: 0.7, // seconds a trail takes to fade
    thick: 3, // ribbon thickness in pixels
    windOpacity: 0.05,
    frost: 33, // frost specks per ribbon
    depth: 1, // 1 lets ribbons pass behind the front trees
    pixel: 2, // CSS pixels per wind pixel (0 matches the landscape)
    windFps: 15, // drawings per second, held in between like hand-drawn animation
    // How trees react when a ribbon touches them.
    hitRadius: 4, // pixels of reach around a tree
    stepMs: 90, // per one-pixel step
    holdMs: 200, // time held at full bend
    tierLagMs: 70, // each tier starts this long after the one below
    follow: 1, // 1 makes the top two tiers overshoot once and settle
    hdrAmount: 1, // pixels of sway: header trees
    fgAmount: 1, // front landscape trees
    midAmount: 1, // middle trees
    bgAmount: 1, // back trees
    still: 0, // bottom tiers that never move
    gustMid: 0, // 1 lets visible gusts push the middle row too (front and header trees always)
    // Now and then a distant breeze ripples through part of the far forest.
    breezeEvery: 7, // seconds between distant breezes (±40%)
    breezeWidth: 0.65, // how much of the screen width one crosses
    breezeSpeed: 90, // px / s it travels (slower than a near gust)
    breezeChance: 0.55, // share of the trees it crosses that stir
    breezeSlow: 1.5, // far trees sway this much slower
    // A gust tears the chimney smoke apart and carries the puffs off.
    smokeScatter: 24, // pixels a puff at the top of the plume is carried downwind
    smokeSpread: 2, // pixels of up-and-down tumble
    smokeScatterMs: 1150, // time for a blown puff to thin out to nothing
    smokeBits: 1, // single-pixel wisps that tear off each blown puff
};
