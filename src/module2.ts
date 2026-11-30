/**
 * 《云间花铺》模块 2：种植系统
 * Version: 1.0
 *
 * 依赖：module1.ts
 *
 * 功能：
 * 1. 土地初始化与解锁
 * 2. 花种购买
 * 3. 每日天气生成与播种天气锁定
 * 4. 播种、生长、浇水、成熟
 * 5. 花材品质与收获数量
 * 6. 收获入库及满仓保护
 *
 * 所有生长状态由时间戳计算，不依赖定时器累加。
 */

import {
  GameResources,
  Quality,
  addSeed,
  removeSeed,
  spendResource,
  depositItem,
} from "./module1";

// ============================================================
// 一、类型定义
// ============================================================

export type Weather = "sunny" | "rainy" | "drought";

export type Season = "spring" | "summer" | "autumn" | "winter";

export type PlotStatus = "empty" | "growing" | "ready";

export interface FlowerDefinition {
  id: string;
  name: string;
  seedId: string;
  seedPrice: number;
  growthMinutes: number;
  minYield: number;
  maxYield: number;
  unitSellPrice: number;
  requiredRank: number;
  seasonal: boolean;
  availableSeason?: Season;
}

export interface PlantingPlot {
  id: number;
  unlocked: boolean;
  flowerId: string | null;
  plantedAt: number | null;
  readyAt: number | null;
  baseGrowthMs: number;
  weather: Weather | null;
  watered: boolean;
  wateredAt: number | null;
}

export interface PlantingState {
  plots: PlantingPlot[];
  randomState: number;

  // 轮换花种每日购买记录
  seasonalPurchaseDay: string;
  seasonalSeedPurchases: Record<string, number>;
}

export interface PlantingModifiers {
  /**
   * 优质率额外增加的百分点。
   * 例如 5 表示增加5个百分点。
   */
  fineBonus: number;

  /**
   * 稀有率额外增加的百分点。
   */
  rareBonus: number;
}

export interface PlantingResult {
  success: boolean;
  reason?: string;
}

export interface HarvestResult extends PlantingResult {
  flowerId?: string;
  quantity?: number;
  quality?: Quality;
}

export interface WeatherDay {
  dayKey: string;
  weather: Weather;
}

// ============================================================
// 二、花种配置
// ============================================================

export const FLOWER_CONFIG: Record<string, FlowerDefinition> = {
  daisy: {
    id: "daisy",
    name: "雏菊",
    seedId: "daisy_seed",
    seedPrice: 6,
    growthMinutes: 2,
    minYield: 1,
    maxYield: 2,
    unitSellPrice: 5,
    requiredRank: 0,
    seasonal: false,
  },

  rose: {
    id: "rose",
    name: "玫瑰",
    seedId: "rose_seed",
    seedPrice: 25,
    growthMinutes: 10,
    minYield: 2,
    maxYield: 3,
    unitSellPrice: 12,
    requiredRank: 1,
    seasonal: false,
  },

  orchid: {
    id: "orchid",
    name: "兰花",
    seedId: "orchid_seed",
    seedPrice: 58,
    growthMinutes: 45,
    minYield: 2,
    maxYield: 2,
    unitSellPrice: 35,
    requiredRank: 2,
    seasonal: false,
  },

  winter_plum: {
    id: "winter_plum",
    name: "寒梅",
    seedId: "winter_plum_seed",
    seedPrice: 135,
    growthMinutes: 120,
    minYield: 2,
    maxYield: 2,
    unitSellPrice: 80,
    requiredRank: 3,
    seasonal: false,
  },

  green_bamboo: {
    id: "green_bamboo",
    name: "青竹",
    seedId: "bamboo_seed",
    seedPrice: 52,
    growthMinutes: 30,
    minYield: 2,
    maxYield: 3,
    unitSellPrice: 25,
    requiredRank: 0,
    seasonal: true,
    availableSeason: "spring",
  },
};

// ============================================================
// 三、种植系统配置
// ============================================================

export const PLANTING_CONFIG = {
  initialPlotCount: 2,
  maxPlotCount: 12,

  plotUnlockBaseCost: 100,
  plotUnlockCostMultiplier: 1.8,

  droughtGrowthMultiplier: 1.5,
  wateringRemainingTimeMultiplier: 0.8,

  weatherProbability: {
    sunny: 0.60,
    rainy: 0.25,
    drought: 0.15,
  },
} as const;

interface QualityConfig {
  normal: number;
  fine: number;
  rare: number;
  wateredNormal: number;
  wateredFine: number;
  wateredRare: number;
  maxFine: number;
  maxRare: number;
}

const QUALITY_CONFIG: QualityConfig = {
  normal: 70,
  fine: 25,
  rare: 5,
  wateredNormal: 55,
  wateredFine: 35,
  wateredRare: 10,
  maxFine: 50,
  maxRare: 20,
};

// 声望等级门槛，和模块1保持一致。
const RANK_THRESHOLDS = [
  0,     // 学徒
  200,   // 花艺师
  800,   // 掌柜
  2000,  // 名匠
  5000,  // 花道宗师
];

// ============================================================
// 四、随机数
// ============================================================

/**
 * 可保存状态的伪随机数生成器。
 * 相同初始种子和相同操作顺序会得到相同结果。
 */
export function nextRandom(state: PlantingState): number {
  let value = state.randomState;

  value += 0x6D2B79F5;

  let t = value;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

  state.randomState = value >>> 0;

  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function hashString(input: string): number {
  let hash = 2166136261;

  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}

// ============================================================
// 五、初始化土地
// ============================================================

function createEmptyPlot(id: number, unlocked: boolean): PlantingPlot {
  return {
    id,
    unlocked,
    flowerId: null,
    plantedAt: null,
    readyAt: null,
    baseGrowthMs: 0,
    weather: null,
    watered: false,
    wateredAt: null,
  };
}

export function createPlantingState(
  randomSeed = 20261201,
): PlantingState {
  const plots: PlantingPlot[] = [];

  for (
    let i = 1;
    i <= PLANTING_CONFIG.maxPlotCount;
    i++
  ) {
    plots.push(
      createEmptyPlot(
        i,
        i <= PLANTING_CONFIG.initialPlotCount,
      ),
    );
  }

  return {
    plots,
    randomState: randomSeed >>> 0,
    seasonalPurchaseDay: "",
    seasonalSeedPurchases: {},
  };
}

export function getUnlockedPlotCount(
  state: PlantingState,
): number {
  return state.plots.filter(plot => plot.unlocked).length;
}

export function getEmptyPlotCount(
  state: PlantingState,
): number {
  return state.plots.filter(
    plot => plot.unlocked && plot.flowerId === null,
  ).length;
}

// ============================================================
// 六、土地解锁
// ============================================================

export function getPlotUnlockCost(
  targetPlotNumber: number,
): number {
  if (
    !Number.isInteger(targetPlotNumber) ||
    targetPlotNumber < 3 ||
    targetPlotNumber > PLANTING_CONFIG.maxPlotCount
  ) {
    throw new Error("土地编号不合法");
  }

  // 暂定：金币必须为整数，小数向上取整。
  return Math.ceil(
    PLANTING_CONFIG.plotUnlockBaseCost *
    Math.pow(
      PLANTING_CONFIG.plotUnlockCostMultiplier,
      targetPlotNumber - 3,
    ),
  );
}

export function unlockNextPlot(
  state: PlantingState,
  resources: GameResources,
): PlantingResult {
  const nextNumber = getUnlockedPlotCount(state) + 1;

  if (nextNumber > PLANTING_CONFIG.maxPlotCount) {
    return {
      success: false,
      reason: "土地已全部解锁",
    };
  }

  const cost = getPlotUnlockCost(nextNumber);

  if (resources.wallet.coins < cost) {
    return {
      success: false,
      reason: "金币不足",
    };
  }

  if (!spendResource(resources, "coins", cost)) {
    return {
      success: false,
      reason: "金币不足",
    };
  }

  const plot = state.plots[nextNumber - 1];

  plot.unlocked = true;

  return {
    success: true,
  };
}

// ============================================================
// 七、时间与季节
// ============================================================

/**
 * timezoneOffsetMinutes：
 * 当地时间相对UTC的分钟数。
 *
 * 例如：
 * UTC+8 传入 480。
 * UTC+9 传入 540。
 *
 * 游戏正式运行时由平台层提供玩家本地时区。
 */
export function getLocalDayKey(
  timestamp: number,
  timezoneOffsetMinutes: number,
): string {
  const localTime = new Date(
    timestamp + timezoneOffsetMinutes * 60_000,
  );

  const year = localTime.getUTCFullYear();
  const month = String(
    localTime.getUTCMonth() + 1,
  ).padStart(2, "0");

  const day = String(
    localTime.getUTCDate(),
  ).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

/**
 * 根据策划案的四季循环计算当前季节。
 *
 * 纪元：2026-12-01 00:00 UTC+8
 * 春季第1天。
 *
 * 每季7天，总周期28天。
 */
export function getCurrentSeason(
  timestamp: number,
  timezoneOffsetMinutes = 480,
): {
  season: Season;
  dayOfSeason: number;
  dayOfCycle: number;
} {
  const epoch = Date.UTC(2026, 11, 1, 0, 0, 0)
    - 480 * 60_000;

  const localNow =
    timestamp + timezoneOffsetMinutes * 60_000;

  const localEpoch =
    epoch + timezoneOffsetMinutes * 60_000;

  const elapsedDays = Math.floor(
    (localNow - localEpoch) / 86_400_000,
  );

  const dayOfCycle =
    ((elapsedDays % 28) + 28) % 28;

  const seasonIndex = Math.floor(dayOfCycle / 7);

  const seasons: Season[] = [
    "spring",
    "summer",
    "autumn",
    "winter",
  ];

  return {
    season: seasons[seasonIndex],
    dayOfSeason: (dayOfCycle % 7) + 1,
    dayOfCycle: dayOfCycle + 1,
  };
}

// ============================================================
// 八、每日天气
// ============================================================

/**
 * 天气由世界随机种子 + 本地日期决定。
 *
 * 同一天所有土地使用同一种天气。
 * 相同世界种子、日期、时区会得到相同天气。
 */
export function getWeatherForDay(
  timestamp: number,
  worldSeed: number,
  timezoneOffsetMinutes = 480,
): WeatherDay {
  const dayKey = getLocalDayKey(
    timestamp,
    timezoneOffsetMinutes,
  );

  const random = hashString(
    `${worldSeed}:${dayKey}`,
  ) / 4294967296;

  const config = PLANTING_CONFIG.weatherProbability;

  let weather: Weather;

  if (random < config.sunny) {
    weather = "sunny";
  } else if (
    random < config.sunny + config.rainy
  ) {
    weather = "rainy";
  } else {
    weather = "drought";
  }

  return {
    dayKey,
    weather,
  };
}

// ============================================================
// 九、购买种子
// ============================================================

export function buySeed(
  state: PlantingState,
  resources: GameResources,
  flowerId: string,
  quantity: number,
  timestamp: number,
  timezoneOffsetMinutes = 480,
): PlantingResult {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    return {
      success: false,
      reason: "购买数量不合法",
    };
  }

  const flower = FLOWER_CONFIG[flowerId];

  if (!flower) {
    return {
      success: false,
      reason: "未知花种",
    };
  }

  if (
    resources.wallet.reputation <
    RANK_THRESHOLDS[flower.requiredRank]
  ) {
    return {
      success: false,
      reason: "声望等级不足",
    };
  }

  const dayKey = getLocalDayKey(
    timestamp,
    timezoneOffsetMinutes,
  );

  // 日期变化时重置每日购买记录。
  if (state.seasonalPurchaseDay !== dayKey) {
    state.seasonalPurchaseDay = dayKey;
    state.seasonalSeedPurchases = {};
  }

  if (flower.seasonal) {
    const season = getCurrentSeason(
      timestamp,
      timezoneOffsetMinutes,
    ).season;

    if (season !== flower.availableSeason) {
      return {
        success: false,
        reason: "该轮换花种当前不在开放季节",
      };
    }

    const purchased =
      state.seasonalSeedPurchases[flower.seedId] ?? 0;

    if (purchased + quantity > 20) {
      return {
        success: false,
        reason: `该花种今日最多购买20颗，已购买${purchased}颗`,
      };
    }
  }

  const totalCost = flower.seedPrice * quantity;

  if (resources.wallet.coins < totalCost) {
    return {
      success: false,
      reason: "金币不足",
    };
  }

  if (!spendResource(resources, "coins", totalCost)) {
    return {
      success: false,
      reason: "金币不足",
    };
  }

  addSeed(resources, flower.seedId, quantity);

  if (flower.seasonal) {
    state.seasonalSeedPurchases[flower.seedId] =
      (state.seasonalSeedPurchases[flower.seedId] ?? 0)
      + quantity;
  }

  return {
    success: true,
  };
}

// ============================================================
// 十、播种
// ============================================================

export function sowFlower(
  state: PlantingState,
  resources: GameResources,
  plotId: number,
  flowerId: string,
  timestamp: number,
  worldSeed: number,
  timezoneOffsetMinutes = 480,
): PlantingResult {
  const plot = state.plots.find(
    item => item.id === plotId,
  );

  if (!plot || !plot.unlocked) {
    return {
      success: false,
      reason: "土地尚未解锁",
    };
  }

  if (plot.flowerId !== null) {
    return {
      success: false,
      reason: "这块土地已经有作物",
    };
  }

  const flower = FLOWER_CONFIG[flowerId];

  if (!flower) {
    return {
      success: false,
      reason: "未知花种",
    };
  }

  if (
    resources.wallet.reputation <
    RANK_THRESHOLDS[flower.requiredRank]
  ) {
    return {
      success: false,
      reason: "尚未解锁该花种",
    };
  }

  const seedCount =
    resources.seedBag[flower.seedId] ?? 0;

  if (seedCount < 1) {
    return {
      success: false,
      reason: "种子数量不足",
    };
  }

  const weatherInfo = getWeatherForDay(
    timestamp,
    worldSeed,
    timezoneOffsetMinutes,
  );

  const baseGrowthMs =
    flower.growthMinutes * 60_000;

  let initialGrowthMs = baseGrowthMs;

  let watered = false;
  let wateredAt: number | null = null;

  if (weatherInfo.weather === "drought") {
    initialGrowthMs =
      baseGrowthMs *
      PLANTING_CONFIG.droughtGrowthMultiplier;
  }

  if (weatherInfo.weather === "rainy") {
    // 雨天自动浇水，按浇水效果计算。
    watered = true;
    wateredAt = timestamp;

    initialGrowthMs =
      baseGrowthMs *
      PLANTING_CONFIG.wateringRemainingTimeMultiplier;
  }

  const removeResult = removeSeed(
    resources,
    flower.seedId,
    1,
  );

  if (!removeResult.success) {
    return {
      success: false,
      reason: "种子扣除失败",
    };
  }

  plot.flowerId = flowerId;
  plot.plantedAt = timestamp;
  plot.baseGrowthMs = baseGrowthMs;
  plot.weather = weatherInfo.weather;
  plot.watered = watered;
  plot.wateredAt = wateredAt;
  plot.readyAt = timestamp + initialGrowthMs;

  return {
    success: true,
  };
}

// ============================================================
// 十一、浇水
// ============================================================

export function waterPlot(
  plot: PlantingPlot,
  timestamp: number,
): PlantingResult {
  if (!plot.unlocked || !plot.flowerId) {
    return {
      success: false,
      reason: "这块土地没有正在生长的作物",
    };
  }

  if (plot.readyAt === null) {
    return {
      success: false,
      reason: "作物状态异常",
    };
  }

  if (timestamp >= plot.readyAt) {
    return {
      success: false,
      reason: "作物已经成熟，无需浇水",
    };
  }

  if (plot.watered) {
    return {
      success: false,
      reason: "这株作物已经浇过水",
    };
  }

  if (plot.plantedAt === null) {
    return {
      success: false,
      reason: "作物种植时间缺失",
    };
  }

  const elapsed = Math.max(
    0,
    timestamp - plot.plantedAt,
  );

  // 旱天浇水取消50%的生长惩罚。
  // 再按策划案缩短当前剩余基础生长时间20%。
  const remainingBaseTime = Math.max(
    0,
    plot.baseGrowthMs - elapsed,
  );

  const newRemainingTime =
    remainingBaseTime *
    PLANTING_CONFIG.wateringRemainingTimeMultiplier;

  plot.readyAt = timestamp + newRemainingTime;

  plot.watered = true;
  plot.wateredAt = timestamp;

  return {
    success: true,
  };
}

export function waterPlotById(
  state: PlantingState,
  plotId: number,
  timestamp: number,
): PlantingResult {
  const plot = state.plots.find(
    item => item.id === plotId,
  );

  if (!plot) {
    return {
      success: false,
      reason: "土地不存在",
    };
  }

  return waterPlot(plot, timestamp);
}

// ============================================================
// 十二、作物状态与成熟检查
// ============================================================

export function getPlotStatus(
  plot: PlantingPlot,
  timestamp: number,
): PlotStatus {
  if (!plot.unlocked || plot.flowerId === null) {
    return "empty";
  }

  if (
    plot.readyAt !== null &&
    timestamp >= plot.readyAt
  ) {
    return "ready";
  }

  return "growing";
}

export function getRemainingGrowthMs(
  plot: PlantingPlot,
  timestamp: number,
): number {
  if (
    !plot.flowerId ||
    plot.readyAt === null
  ) {
    return 0;
  }

  return Math.max(
    0,
    plot.readyAt - timestamp,
  );
}

export function getReadyPlots(
  state: PlantingState,
  timestamp: number,
): PlantingPlot[] {
  return state.plots.filter(
    plot => getPlotStatus(plot, timestamp) === "ready",
  );
}

// ============================================================
// 十三、品质概率
// ============================================================

function getQualityProbabilities(
  watered: boolean,
  modifiers: PlantingModifiers,
): {
  normal: number;
  fine: number;
  rare: number;
} {
  const base = QUALITY_CONFIG;

  let fine = watered
    ? base.wateredFine
    : base.fine;

  let rare = watered
    ? base.wateredRare
    : base.rare;

  fine += modifiers.fineBonus;
  rare += modifiers.rareBonus;

  // 稀有率最高20%，优质率最高50%。
  rare = Math.max(
    0,
    Math.min(base.maxRare, rare),
  );

  fine = Math.max(
    0,
    Math.min(base.maxFine, fine),
  );

  // 保证概率总和不超过100%。
  if (fine + rare > 100) {
    fine = 100 - rare;
  }

  const normal = 100 - fine - rare;

  return {
    normal,
    fine,
    rare,
  };
}

export function rollFlowerQuality(
  state: PlantingState,
  watered: boolean,
  modifiers: PlantingModifiers = {
    fineBonus: 0,
    rareBonus: 0,
  },
): Quality {
  const probabilities = getQualityProbabilities(
    watered,
    modifiers,
  );

  const roll = nextRandom(state) * 100;

  if (roll < probabilities.rare) {
    return "rare";
  }

  if (roll < probabilities.rare + probabilities.fine) {
    return "fine";
  }

  return "normal";
}

// ============================================================
// 十四、收获
// ============================================================

function rollYield(
  state: PlantingState,
  flower: FlowerDefinition,
): number {
  const range =
    flower.maxYield - flower.minYield + 1;

  return (
    flower.minYield +
    Math.floor(nextRandom(state) * range)
  );
}

/**
 * 收获规则：
 *
 * 1. 只有成熟作物可以收获。
 * 2. 收获数量由花种配置决定。
 * 3. 每次收获判定一次品质。
 * 4. 仓库满或空间不足时，不清除土地上的作物。
 * 5. 入库成功后才清空土地。
 */
export function harvestPlot(
  state: PlantingState,
  resources: GameResources,
  plotId: number,
  timestamp: number,
  modifiers: PlantingModifiers = {
    fineBonus: 0,
    rareBonus: 0,
  },
): HarvestResult {
  const plot = state.plots.find(
    item => item.id === plotId,
  );

  if (!plot || !plot.unlocked) {
    return {
      success: false,
      reason: "土地不存在或尚未解锁",
    };
  }

  if (!plot.flowerId) {
    return {
      success: false,
      reason: "土地上没有作物",
    };
  }

  if (getPlotStatus(plot, timestamp) !== "ready") {
    return {
      success: false,
      reason: "作物尚未成熟",
    };
  }

  const flower = FLOWER_CONFIG[plot.flowerId];

  if (!flower) {
    return {
      success: false,
      reason: "花种配置不存在",
    };
  }

  const quantity = rollYield(state, flower);

  const quality = rollFlowerQuality(
    state,
    plot.watered,
    modifiers,
  );

  const result = depositItem(
    resources,
    flower.id,
    quantity,
    quality,
  );

  if (!result.success) {
    // 仓库空间不足，保留成熟作物。
    return {
      success: false,
      reason: "仓库空间不足，请整理仓库后再收获",
    };
  }

  // 只有成功入库后才清空土地。
  plot.flowerId = null;
  plot.plantedAt = null;
  plot.readyAt = null;
  plot.baseGrowthMs = 0;
  plot.weather = null;
  plot.watered = false;
  plot.wateredAt = null;

  return {
    success: true,
    flowerId: flower.id,
    quantity,
    quality,
  };
}

// ============================================================
// 十五、种植信息查询
// ============================================================

export function getPlotInfo(
  plot: PlantingPlot,
  timestamp: number,
) {
  const status = getPlotStatus(plot, timestamp);

  const flower = plot.flowerId
    ? FLOWER_CONFIG[plot.flowerId]
    : null;

  return {
    id: plot.id,
    unlocked: plot.unlocked,
    status,
    flowerId: plot.flowerId,
    flowerName: flower?.name ?? null,
    weather: plot.weather,
    watered: plot.watered,
    plantedAt: plot.plantedAt,
    readyAt: plot.readyAt,
    remainingMs: getRemainingGrowthMs(
      plot,
      timestamp,
    ),
  };
}

// ============================================================
// 十六、模块2测试
// ============================================================

function testAssert(
  condition: boolean,
  message: string,
): void {
  if (!condition) {
    throw new Error(`测试失败：${message}`);
  }
}

export function runModule2Tests(): string[] {
  const passed: string[] = [];

  const now = Date.UTC(2026, 11, 1, 0, 0, 0)
    - 480 * 60_000;

  const worldSeed = 123456;

  // 测试1：初始土地数量。
  {
    const state = createPlantingState();

    testAssert(
      getUnlockedPlotCount(state) === 2,
      "初始应有2块土地",
    );

    testAssert(
      state.plots.length === 12,
      "土地总上限应为12块",
    );

    passed.push("测试1：初始土地通过");
  }

  // 测试2：第三块土地解锁价格。
  {
    testAssert(
      getPlotUnlockCost(3) === 100,
      "第三块土地价格应为100",
    );

    testAssert(
      getPlotUnlockCost(4) === 180,
      "第四块土地价格应为180",
    );

    passed.push("测试2：土地解锁价格通过");
  }

  // 测试3：土地解锁。
  {
    const state = createPlantingState();
    const resources = {
      wallet: {
        coins: 100,
        dew: 0,
        reputation: 0,
      },
      warehouse: {
        level: 1,
        capacity: 60,
        stacks: [],
      },
      seedBag: {},
    };

    const result = unlockNextPlot(state, resources);

    testAssert(result.success, "第三块土地解锁失败");

    testAssert(
      getUnlockedPlotCount(state) === 3,
      "解锁后应有3块土地",
    );

    testAssert(
      resources.wallet.coins === 0,
      "解锁后金币应扣除100",
    );

    passed.push("测试3：土地解锁操作通过");
  }

  // 测试4：每日天气稳定。
  {
    const first = getWeatherForDay(
      now,
      worldSeed,
      480,
    );

    const second = getWeatherForDay(
      now + 3_600_000,
      worldSeed,
      480,
    );

    testAssert(
      first.weather === second.weather,
      "同一天的天气应保持一致",
    );

    passed.push("测试4：每日天气稳定性通过");
  }

  // 测试5：购买种子。
  {
    const state = createPlantingState();

    const resources = {
      wallet: {
        coins: 60,
        dew: 0,
        reputation: 0,
      },
      warehouse: {
        level: 1,
        capacity: 60,
        stacks: [],
      },
      seedBag: {},
    };

    const result = buySeed(
      state,
      resources,
      "daisy",
      2,
      now,
      480,
    );

    testAssert(result.success, "购买雏菊种子失败");

    testAssert(
      resources.seedBag.daisy_seed === 2,
      "应获得2颗雏菊种子",
    );

    testAssert(
      resources.wallet.coins === 48,
      "应扣除12金币",
    );

    passed.push("测试5：购买种子通过");
  }

  // 测试6：播种并消耗种子。
  {
    const state = createPlantingState(100);
    const resources = {
      wallet: {
        coins: 0,
        dew: 0,
        reputation: 0,
      },
      warehouse: {
        level: 1,
        capacity: 60,
        stacks: [],
      },
      seedBag: {
        daisy_seed: 1,
      },
    };

    const result = sowFlower(
      state,
      resources,
      1,
      "daisy",
      now,
      worldSeed,
      480,
    );

    testAssert(result.success, "播种失败");

    testAssert(
      (resources.seedBag.daisy_seed ?? 0) === 0,
      "播种后种子应减少至0",
    );

    testAssert(
      state.plots[0].flowerId === "daisy",
      "土地上应有雏菊",
    );

    passed.push("测试6：播种通过");
  }

  // 测试7：未成熟不能收获。
  {
    const state = createPlantingState(100);
    const resources = {
      wallet: {
        coins: 0,
        dew: 0,
        reputation: 0,
      },
      warehouse: {
        level: 1,
        capacity: 60,
        stacks: [],
      },
      seedBag: {
        daisy_seed: 1,
      },
    };

    sowFlower(
      state,
      resources,
      1,
      "daisy",
      now,
      worldSeed,
      480,
    );

    const result = harvestPlot(
      state,
      resources,
      1,
      now + 30_000,
    );

    testAssert(
      !result.success,
      "未成熟作物不能收获",
    );

    passed.push("测试7：成熟前收获保护通过");
  }

  // 测试8：浇水只能一次。
  {
    const state = createPlantingState(100);
    const resources = {
      wallet: {
        coins: 0,
        dew: 0,
        reputation: 0,
      },
      warehouse: {
        level: 1,
        capacity: 60,
        stacks: [],
      },
      seedBag: {
        daisy_seed: 1,
      },
    };

    sowFlower(
      state,
      resources,
      1,
      "daisy",
      now,
      worldSeed,
      480,
    );

    const first = waterPlotById(
      state,
      1,
      now + 10_000,
    );

    const second = waterPlotById(
      state,
      1,
      now + 20_000,
    );

    testAssert(first.success, "第一次浇水应成功");
    testAssert(!second.success, "第二次浇水应失败");

    passed.push("测试8：浇水次数限制通过");
  }

  // 测试9：浇水缩短剩余时间。
  {
    const state = createPlantingState(100);
    const resources = {
      wallet: {
        coins: 0,
        dew: 0,
        reputation: 0,
      },
      warehouse: {
        level: 1,
        capacity: 60,
        stacks: [],
      },
      seedBag: {
        daisy_seed: 1,
      },
    };

    sowFlower(
      state,
      resources,
      1,
      "daisy",
      now,
      worldSeed,
      480,
    );

    const oldReadyAt = state.plots[0].readyAt!;

    waterPlotById(
      state,
      1,
      now + 30_000,
    );

    const newReadyAt = state.plots[0].readyAt!;

    testAssert(
      newReadyAt < oldReadyAt,
      "浇水后成熟时间应提前",
    );

    passed.push("测试9：浇水缩短时间通过");
  }

  // 测试10：满仓不能丢失成熟作物。
  {
    const state = createPlantingState(100);

    const resources = {
      wallet: {
        coins: 0,
        dew: 0,
        reputation: 0,
      },
      warehouse: {
        level: 1,
        capacity: 1,
        stacks: [
          {
            itemId: "wrapping_paper",
            quality: "normal" as Quality,
            quantity: 1,
          },
        ],
      },
      seedBag: {
        daisy_seed: 1,
      },
    };

    sowFlower(
      state,
      resources,
      1,
      "daisy",
      now,
      worldSeed,
      480,
    );

    const plot = state.plots[0];

    // 测试中将成熟时间设为当前时间。
    plot.readyAt = now;

    const result = harvestPlot(
      state,
      resources,
      1,
      now,
    );

    testAssert(
      !result.success,
      "满仓收获应失败",
    );

    testAssert(
      plot.flowerId === "daisy",
      "满仓时成熟作物必须保留",
    );

    passed.push("测试10：满仓收获保护通过");
  }

  // 测试11：成熟后可以收获并清空土地。
  {
    const state = createPlantingState(100);

    const resources = {
      wallet: {
        coins: 0,
        dew: 0,
        reputation: 0,
      },
      warehouse: {
        level: 1,
        capacity: 60,
        stacks: [],
      },
      seedBag: {
        daisy_seed: 1,
      },
    };

    sowFlower(
      state,
      resources,
      1,
      "daisy",
      now,
      worldSeed,
      480,
    );

    const plot = state.plots[0];

    plot.readyAt = now;

    const result = harvestPlot(
      state,
      resources,
      1,
      now,
    );

    testAssert(result.success, "成熟作物应能收获");

    testAssert(
      plot.flowerId === null,
      "收获后土地应清空",
    );

    testAssert(
      (result.quantity ?? 0) >= 1 &&
      (result.quantity ?? 0) <= 2,
      "雏菊收获数量应为1到2",
    );

    passed.push("测试11：成熟收获通过");
  }

  // 测试12：花种声望限制。
  {
    const state = createPlantingState();

    const resources = {
      wallet: {
        coins: 1000,
        dew: 0,
        reputation: 0,
      },
      warehouse: {
        level: 1,
        capacity: 60,
        stacks: [],
      },
      seedBag: {},
    };

    const result = buySeed(
      state,
      resources,
      "rose",
      1,
      now,
      480,
    );

    testAssert(
      !result.success,
      "学徒不能购买玫瑰种子",
    );

    passed.push("测试12：花种解锁限制通过");
  }

  return passed;
}
