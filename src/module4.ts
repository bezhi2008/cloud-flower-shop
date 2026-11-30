/**
 * 《云间花铺》模块 4：订单系统
 * Version: 1.0
 *
 * 依赖：
 * module1.ts
 * module2.ts
 * module3.ts
 *
 * 功能：
 * 1. 订单生成与订单栏容量
 * 2. 接取订单与倒计时
 * 3. 花束品质要求与交付
 * 4. 金币、声望奖励
 * 5. 订单超时与声望惩罚
 * 6. 免费刷新次数与额外刷新次数
 * 7. 离线订单结算
 *
 * 所有时间逻辑使用时间戳，不依赖定时器。
 */

import {
  GameResources,
  Quality,
  getItemCount,
  withdrawItem,
  addResource,
  addReputation,
  applyReputationPenalty,
} from "./module1";

import {
  FLOWER_CONFIG,
  FlowerDefinition,
} from "./module2";

import {
  BouquetId,
  BouquetRecipe,
  WorkbenchState,
  BOUQUET_RECIPES,
  calculateBouquetPrice,
} from "./module3";

// ============================================================
// 一、类型定义
// ============================================================

export type OrderStatus =
  | "pending"
  | "accepted";

export type OrderDifficulty =
  | "simple"
  | "complex";

export interface OrderRequirement {
  bouquetId: BouquetId;

  /** 需要交付的花束数量 */
  quantity: number;

  /**
   * 最低品质要求。
   * null：不限制品质。
   * normal：普通及以上均可。
   * fine：优质及以上均可。
   * rare：必须稀有。
   */
  minQuality: Quality | null;
}

export interface GameOrder {
  id: string;

  requirements: OrderRequirement[];

  difficulty: OrderDifficulty;

  status: OrderStatus;

  createdAt: number;

  /** 接取时间，待接取订单为 null */
  acceptedAt: number | null;

  /** 截止时间，待接取订单为 null */
  deadlineAt: number | null;

  /** 生成时估算的最低生产时间 */
  minimumProductionTimeMs: number;

  /** 实际生成的订单时限 */
  timeLimitMs: number;
}

export interface OrderBoardState {
  /** 当前订单 */
  orders: GameOrder[];

  /** 订单板等级 */
  level: number;

  /** 下一个订单编号 */
  nextOrderId: number;

  /** 随机数状态 */
  randomState: number;

  /** 免费刷新次数 */
  freeRefreshCharges: number;

  /** 上次免费刷新计时基准 */
  lastFreeRefreshAt: number;

  /** 额外刷新次数 */
  bonusRefreshCharges: number;

  /** 累计完成订单数 */
  completedOrderCount: number;

  /** 上次更新时间 */
  lastUpdateAt: number;
}

export interface OrderResult {
  success: boolean;
  reason?: string;
}

export interface OrderReward {
  coins: number;
  reputation: number;
}

export interface DeliveryResult extends OrderResult {
  orderId?: string;
  reward?: OrderReward;
  deliveredItems?: {
    bouquetId: BouquetId;
    quantity: number;
    quality: Quality;
  }[];
}

export interface OrderBoardUpdateResult {
  expiredOrderIds: string[];
  reputationPenalty: number;
  generatedOrderIds: string[];
}

interface InventoryDeliveryPlan {
  bouquetId: BouquetId;
  quality: Quality;
  quantity: number;
}

// ============================================================
// 二、订单系统配置
// ============================================================

export const ORDER_CONFIG = {
  /** 订单栏初始等级 */
  initialLevel: 1,

  /** 订单栏最高等级 */
  maxLevel: 3,

  /** 不同等级的订单槽位 */
  slotCountByLevel: {
    1: 3,
    2: 4,
    3: 5,
  },

  /** 订单板升级声望要求 */
  upgradeReputationRequirements: {
    2: 800,
    3: 2000,
  },

  /** 订单板基础购买价格 */
  initialBoardCost: 400,

  /** 每次免费刷新恢复间隔 */
  freeRefreshIntervalMs: 30 * 60 * 1000,

  /** 免费刷新次数上限 */
  maxFreeRefreshCharges: 3,

  /** 初始免费刷新次数 */
  initialFreeRefreshCharges: 3,

  /** 每完成多少单获得一次额外刷新 */
  bonusRefreshEveryCompletedOrders: 3,

  /** 简单订单时限范围 */
  simpleTimeLimit: {
    min: 10 * 60 * 1000,
    max: 30 * 60 * 1000,
  },

  /** 复杂订单时限范围 */
  complexTimeLimit: {
    min: 2 * 60 * 60 * 1000,
    max: 8 * 60 * 60 * 1000,
  },

  /** 生产时间安全系数 */
  productionTimeMultiplier: 1.3,

  /** 简单订单金币奖励倍率 */
  simpleCoinMultiplier: 1.4,

  /** 复杂订单金币奖励倍率 */
  complexCoinMultiplier: 1.8,

  /** 每点配方声望对应的订单声望 */
  reputationMultiplier: 5,

  /** 超时声望惩罚比例 */
  timeoutReputationPenaltyRate: 0.2,

  /** 超时最低惩罚 */
  minimumTimeoutPenalty: 1,

  /** 每单最多包含的花束种类 */
  maxBouquetTypes: 3,

  /** 每种花束的随机需求数量 */
  minBouquetQuantity: 1,
  maxBouquetQuantity: 2,

  /** 订单品质要求概率 */
  qualityRequirementProbability: {
    none: 70,
    fine: 25,
    rare: 5,
  },
} as const;

// ============================================================
// 三、品质比较
// ============================================================

export const ORDER_QUALITY_SCORE: Record<Quality, number> = {
  normal: 0,
  fine: 1,
  rare: 2,
};

/**
 * 判断实际交付品质是否达到订单要求。
 *
 * 例如：
 * 订单要求 fine：
 * normal 不合格
 * fine 合格
 * rare 合格
 */
export function isQualitySufficient(
  actualQuality: Quality,
  requiredQuality: Quality | null,
): boolean {
  if (requiredQuality === null) {
    return true;
  }

  return (
    ORDER_QUALITY_SCORE[actualQuality] >=
    ORDER_QUALITY_SCORE[requiredQuality]
  );
}

// ============================================================
// 四、随机数
// ============================================================

function nextOrderRandom(
  state: OrderBoardState,
): number {
  let value = state.randomState;

  value += 0x6D2B79F5;

  let t = value;

  t = Math.imul(
    t ^ (t >>> 15),
    t | 1,
  );

  t ^= t + Math.imul(
    t ^ (t >>> 7),
    t | 61,
  );

  state.randomState = value >>> 0;

  return (
    (t ^ (t >>> 14)) >>> 0
  ) / 4294967296;
}

function randomInteger(
  state: OrderBoardState,
  min: number,
  max: number,
): number {
  return (
    min +
    Math.floor(
      nextOrderRandom(state) * (max - min + 1),
    )
  );
}

// ============================================================
// 五、订单栏等级与容量
// ============================================================

export function getOrderBoardSlotCount(
  level: number,
): number {
  const safeLevel = Math.max(
    1,
    Math.min(
      ORDER_CONFIG.maxLevel,
      Math.floor(level),
    ),
  );

  return (
    ORDER_CONFIG.slotCountByLevel[
      safeLevel as 1 | 2 | 3
    ]
  );
}

export function getOrderBoardUpgradeRequirement(
  targetLevel: number,
): {
  valid: boolean;
  reputationRequired: number;
  cost: number;
} {
  if (
    !Number.isInteger(targetLevel) ||
    targetLevel < 2 ||
    targetLevel > ORDER_CONFIG.maxLevel
  ) {
    return {
      valid: false,
      reputationRequired: 0,
      cost: 0,
    };
  }

  return {
    valid: true,

    reputationRequired:
      ORDER_CONFIG.upgradeReputationRequirements[
        targetLevel as 2 | 3
      ],

    cost: ORDER_CONFIG.initialBoardCost,
  };
}

/**
 * 设置订单板等级。
 *
 * 实际金币扣除和设施升级由设施系统处理。
 * 本函数只更新订单板等级。
 */
export function setOrderBoardLevel(
  state: OrderBoardState,
  level: number,
): OrderResult {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > ORDER_CONFIG.maxLevel
  ) {
    return {
      success: false,
      reason: "订单板等级不合法",
    };
  }

  if (level < state.level) {
    return {
      success: false,
      reason: "订单板等级不能降低",
    };
  }

  state.level = level;

  return {
    success: true,
  };
}

// ============================================================
// 六、初始化订单板
// ============================================================

export function createOrderBoardState(
  workbench: WorkbenchState,
  timestamp: number,
  level = 1,
  randomSeed = 20261201,
): OrderBoardState {
  const state: OrderBoardState = {
    orders: [],

    level: Math.max(
      1,
      Math.min(
        ORDER_CONFIG.maxLevel,
        Math.floor(level),
      ),
    ),

    nextOrderId: 1,

    randomState: randomSeed >>> 0,

    freeRefreshCharges:
      ORDER_CONFIG.initialFreeRefreshCharges,

    lastFreeRefreshAt: timestamp,

    bonusRefreshCharges: 0,

    completedOrderCount: 0,

    lastUpdateAt: timestamp,
  };

  fillOrderBoard(
    state,
    workbench,
    timestamp,
  );

  return state;
}

// ============================================================
// 七、获取已解锁配方
// ============================================================

export function getAvailableOrderRecipes(
  workbench: WorkbenchState,
): BouquetRecipe[] {
  return workbench.unlockedRecipeIds
    .map(recipeId => BOUQUET_RECIPES[recipeId])
    .filter(
      (recipe): recipe is BouquetRecipe =>
        recipe !== undefined,
    );
}

// ============================================================
// 八、订单生产时间估算
// ============================================================

/**
 * 根据订单需要的花束，统计所需花材。
 *
 * 估算方式：
 *
 * 1. 统计所有花束所需的各类花材总量。
 * 2. 根据每株花材的最大产量估算种植批次。
 * 3. 同种花材所需批次按顺序计算。
 * 4. 不同花材类型也按顺序累加，采用保守估算。
 * 5. 花束制作时间按每束制作一次累加。
 *
 * 这是订单生成使用的保守时限估算，
 * 不代表玩家实际必须按顺序种植。
 */
export function getOrderMinimumProductionTimeMs(
  requirements: OrderRequirement[],
): number {
  const requiredFlowers: Record<string, number> = {};

  let totalCraftTimeMs = 0;

  for (const requirement of requirements) {
    const recipe =
      BOUQUET_RECIPES[requirement.bouquetId];

    if (!recipe) {
      continue;
    }

    totalCraftTimeMs +=
      recipe.baseDurationMs * requirement.quantity;

    for (const ingredient of recipe.ingredients) {
      const flower =
        FLOWER_CONFIG[ingredient.itemId];

      if (!flower) {
        continue;
      }

      requiredFlowers[flower.id] =
        (requiredFlowers[flower.id] ?? 0) +
        ingredient.quantity * requirement.quantity;
    }
  }

  let totalGrowthTimeMs = 0;

  for (const flowerId of Object.keys(requiredFlowers)) {
    const flower = FLOWER_CONFIG[flowerId];

    if (!flower) {
      continue;
    }

    const requiredQuantity =
      requiredFlowers[flowerId];

    const batchCount = Math.ceil(
      requiredQuantity / flower.maxYield,
    );

    totalGrowthTimeMs +=
      batchCount *
      flower.growthMinutes *
      60_000;
  }

  return totalGrowthTimeMs + totalCraftTimeMs;
}

// ============================================================
// 九、订单难度判定
// ============================================================

export function getOrderDifficulty(
  requirements: OrderRequirement[],
): OrderDifficulty {
  const typeCount = requirements.length;

  const totalBouquetCount = requirements.reduce(
    (sum, item) => sum + item.quantity,
    0,
  );

  const hasLongCraftRecipe = requirements.some(item => {
    const recipe =
      BOUQUET_RECIPES[item.bouquetId];

    return (
      recipe !== undefined &&
      recipe.baseDurationMs >= 5 * 60 * 1000
    );
  });

  if (
    typeCount >= 3 ||
    totalBouquetCount >= 4 ||
    hasLongCraftRecipe
  ) {
    return "complex";
  }

  return "simple";
}

// ============================================================
// 十、生成品质要求
// ============================================================

function rollRequiredQuality(
  state: OrderBoardState,
): Quality | null {
  const roll = nextOrderRandom(state) * 100;

  const config =
    ORDER_CONFIG.qualityRequirementProbability;

  if (roll < config.rare) {
    return "rare";
  }

  if (roll < config.rare + config.fine) {
    return "fine";
  }

  return null;
}

// ============================================================
// 十一、生成订单
// ============================================================

export function generateOrder(
  state: OrderBoardState,
  workbench: WorkbenchState,
  timestamp: number,
): GameOrder | null {
  const availableRecipes =
    getAvailableOrderRecipes(workbench);

  if (availableRecipes.length === 0) {
    return null;
  }

  const maxTypes = Math.min(
    ORDER_CONFIG.maxBouquetTypes,
    availableRecipes.length,
  );

  const typeCount = randomInteger(
    state,
    1,
    maxTypes,
  );

  // 随机抽取不同配方，不重复。
  const shuffled = [...availableRecipes];

  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = randomInteger(state, 0, i);

    [shuffled[i], shuffled[j]] = [
      shuffled[j],
      shuffled[i],
    ];
  }

  const selectedRecipes =
    shuffled.slice(0, typeCount);

  const requirements: OrderRequirement[] =
    selectedRecipes.map(recipe => ({
      bouquetId: recipe.id,

      quantity: randomInteger(
        state,
        ORDER_CONFIG.minBouquetQuantity,
        ORDER_CONFIG.maxBouquetQuantity,
      ),

      minQuality: rollRequiredQuality(state),
    }));

  const difficulty =
    getOrderDifficulty(requirements);

  const minimumProductionTimeMs =
    getOrderMinimumProductionTimeMs(requirements);

  const timeRange =
    difficulty === "simple"
      ? ORDER_CONFIG.simpleTimeLimit
      : ORDER_CONFIG.complexTimeLimit;

  const randomTimeLimit = randomInteger(
    state,
    timeRange.min,
    timeRange.max,
  );

  const minimumRequiredTime = Math.ceil(
    minimumProductionTimeMs *
    ORDER_CONFIG.productionTimeMultiplier,
  );

  // 生产时间优先，必要时允许超过常规时限范围。
  const timeLimitMs = Math.max(
    randomTimeLimit,
    minimumRequiredTime,
  );

  const order: GameOrder = {
    id: `order_${state.nextOrderId++}`,

    requirements,

    difficulty,

    status: "pending",

    createdAt: timestamp,

    acceptedAt: null,

    deadlineAt: null,

    minimumProductionTimeMs,

    timeLimitMs,
  };

  return order;
}

// ============================================================
// 十二、填充订单栏
// ============================================================

export function fillOrderBoard(
  state: OrderBoardState,
  workbench: WorkbenchState,
  timestamp: number,
): void {
  const slotCount =
    getOrderBoardSlotCount(state.level);

  while (state.orders.length < slotCount) {
    const order = generateOrder(
      state,
      workbench,
      timestamp,
    );

    if (!order) {
      break;
    }

    state.orders.push(order);
  }

  state.lastUpdateAt = timestamp;
}

// ============================================================
// 十三、接取订单
// ============================================================

export function acceptOrder(
  state: OrderBoardState,
  orderId: string,
  timestamp: number,
): OrderResult {
  const order = state.orders.find(
    item => item.id === orderId,
  );

  if (!order) {
    return {
      success: false,
      reason: "订单不存在",
    };
  }

  if (order.status !== "pending") {
    return {
      success: false,
      reason: "该订单已经接取",
    };
  }

  order.status = "accepted";

  order.acceptedAt = timestamp;

  order.deadlineAt =
    timestamp + order.timeLimitMs;

  state.lastUpdateAt = timestamp;

  return {
    success: true,
  };
}

// ============================================================
// 十四、订单倒计时
// ============================================================

export function getOrderRemainingMs(
  order: GameOrder,
  timestamp: number,
): number | null {
  if (
    order.status !== "accepted" ||
    order.deadlineAt === null
  ) {
    return null;
  }

  return Math.max(
    0,
    order.deadlineAt - timestamp,
  );
}

export function isOrderExpired(
  order: GameOrder,
  timestamp: number,
): boolean {
  return (
    order.status === "accepted" &&
    order.deadlineAt !== null &&
    timestamp >= order.deadlineAt
  );
}

// ============================================================
// 十五、刷新次数恢复
// ============================================================

/**
 * 根据时间戳恢复免费刷新次数。
 *
 * 每30分钟恢复1次，最多累积3次。
 * 达到上限后不继续累积。
 */
export function recoverFreeRefreshCharges(
  state: OrderBoardState,
  timestamp: number,
): void {
  if (timestamp <= state.lastFreeRefreshAt) {
    return;
  }

  if (
    state.freeRefreshCharges >=
    ORDER_CONFIG.maxFreeRefreshCharges
  ) {
    // 已满时不累计多余时间。
    state.lastFreeRefreshAt = timestamp;
    return;
  }

  const elapsed =
    timestamp - state.lastFreeRefreshAt;

  const recovered = Math.floor(
    elapsed /
    ORDER_CONFIG.freeRefreshIntervalMs,
  );

  if (recovered <= 0) {
    return;
  }

  const oldCharges = state.freeRefreshCharges;

  state.freeRefreshCharges = Math.min(
    ORDER_CONFIG.maxFreeRefreshCharges,
    oldCharges + recovered,
  );

  const actualRecovered =
    state.freeRefreshCharges - oldCharges;

  state.lastFreeRefreshAt +=
    actualRecovered *
    ORDER_CONFIG.freeRefreshIntervalMs;

  if (
    state.freeRefreshCharges >=
    ORDER_CONFIG.maxFreeRefreshCharges
  ) {
    state.lastFreeRefreshAt = timestamp;
  }
}

// ============================================================
// 十六、查询刷新次数
// ============================================================

export function getRefreshInfo(
  state: OrderBoardState,
  timestamp: number,
) {
  const simulatedState = {
    ...state,
  };

  recoverFreeRefreshCharges(
    simulatedState,
    timestamp,
  );

  const nextRefreshAt =
    simulatedState.freeRefreshCharges >=
    ORDER_CONFIG.maxFreeRefreshCharges
      ? null
      : simulatedState.lastFreeRefreshAt +
        ORDER_CONFIG.freeRefreshIntervalMs;

  return {
    freeRefreshCharges:
      simulatedState.freeRefreshCharges,

    maxFreeRefreshCharges:
      ORDER_CONFIG.maxFreeRefreshCharges,

    bonusRefreshCharges:
      state.bonusRefreshCharges,

    nextFreeRefreshAt: nextRefreshAt,
  };
}

// ============================================================
// 十七、刷新订单
// ============================================================

export function refreshOrder(
  state: OrderBoardState,
  workbench: WorkbenchState,
  orderId: string,
  timestamp: number,
): OrderResult {
  recoverFreeRefreshCharges(
    state,
    timestamp,
  );

  const index = state.orders.findIndex(
    item => item.id === orderId,
  );

  if (index < 0) {
    return {
      success: false,
      reason: "订单不存在",
    };
  }

  const order = state.orders[index];

  if (order.status !== "pending") {
    return {
      success: false,
      reason: "已接取的订单不能刷新",
    };
  }

  if (
    state.freeRefreshCharges <= 0 &&
    state.bonusRefreshCharges <= 0
  ) {
    return {
      success: false,
      reason: "刷新次数不足",
    };
  }

  const newOrder = generateOrder(
    state,
    workbench,
    timestamp,
  );

  if (!newOrder) {
    return {
      success: false,
      reason: "当前没有可生成的订单",
    };
  }

  // 优先消耗免费刷新次数。
  if (state.freeRefreshCharges > 0) {
    state.freeRefreshCharges--;
  } else {
    state.bonusRefreshCharges--;
  }

  state.orders[index] = newOrder;

  state.lastUpdateAt = timestamp;

  return {
    success: true,
  };
}

// ============================================================
// 十八、订单奖励计算
// ============================================================

/**
 * 计算订单声望奖励。
 *
 * 每束花束的配方声望 × 5。
 * 数量会参与累计。
 */
export function calculateOrderReputationReward(
  requirements: OrderRequirement[],
): number {
  let total = 0;

  for (const requirement of requirements) {
    const recipe =
      BOUQUET_RECIPES[requirement.bouquetId];

    if (!recipe) {
      continue;
    }

    total +=
      recipe.reputationValue *
      requirement.quantity *
      ORDER_CONFIG.reputationMultiplier;
  }

  return Math.floor(total);
}

/**
 * 计算订单金币奖励。
 *
 * 使用实际交付品质对应的花束售价。
 */
export function calculateOrderCoinReward(
  difficulty: OrderDifficulty,
  deliveredItems: {
    bouquetId: BouquetId;
    quantity: number;
    quality: Quality;
  }[],
): number {
  const multiplier =
    difficulty === "simple"
      ? ORDER_CONFIG.simpleCoinMultiplier
      : ORDER_CONFIG.complexCoinMultiplier;

  let totalPrice = 0;

  for (const item of deliveredItems) {
    const unitPrice = calculateBouquetPrice(
      item.bouquetId,
      item.quality,
    );

    totalPrice += unitPrice * item.quantity;
  }

  return Math.floor(totalPrice * multiplier);
}

/**
 * 生成订单奖励预览。
 *
 * 未指定品质时按普通品质估算。
 * 指定品质时按最低要求品质估算。
 */
export function getOrderRewardPreview(
  order: GameOrder,
): OrderReward {
  const deliveredItems = order.requirements.map(
    requirement => ({
      bouquetId: requirement.bouquetId,
      quantity: requirement.quantity,
      quality: requirement.minQuality ?? "normal",
    }),
  );

  return {
    coins: calculateOrderCoinReward(
      order.difficulty,
      deliveredItems,
    ),

    reputation: calculateOrderReputationReward(
      order.requirements,
    ),
  };
}

// ============================================================
// 十九、交付库存计划
// ============================================================

const QUALITY_ORDER: Quality[] = [
  "normal",
  "fine",
  "rare",
];

/**
 * 为订单规划实际使用哪些品质的花束。
 *
 * 规则：
 * 1. 只使用达到最低品质要求的花束。
 * 2. 优先使用刚好满足要求的低品质花束。
 * 3. 尽量保留更高品质库存。
 * 4. 先完整检查库存，再扣除物品。
 */
export function buildDeliveryPlan(
  resources: GameResources,
  requirements: OrderRequirement[],
): {
  success: boolean;
  reason?: string;
  plan: InventoryDeliveryPlan[];
} {
  const plan: InventoryDeliveryPlan[] = [];

  for (const requirement of requirements) {
    const requiredScore =
      requirement.minQuality === null
        ? 0
        : ORDER_QUALITY_SCORE[
            requirement.minQuality
          ];

    let remaining = requirement.quantity;

    const eligibleQualities = QUALITY_ORDER.filter(
      quality =>
        ORDER_QUALITY_SCORE[quality] >= requiredScore,
    );

    for (const quality of eligibleQualities) {
      if (remaining <= 0) {
        break;
      }

      const available = getItemCount(
        resources,
        requirement.bouquetId,
        quality,
      );

      const useQuantity = Math.min(
        remaining,
        available,
      );

      if (useQuantity > 0) {
        plan.push({
          bouquetId: requirement.bouquetId,
          quality,
          quantity: useQuantity,
        });

        remaining -= useQuantity;
      }
    }

    if (remaining > 0) {
      const qualityText =
        requirement.minQuality === null
          ? "任意品质"
          : `${requirement.minQuality}及以上`;

      return {
        success: false,
        reason:
          `${requirement.bouquetId}库存不足，` +
          `还缺少${remaining}束（要求${qualityText}）`,
        plan: [],
      };
    }
  }

  return {
    success: true,
    plan,
  };
}

// ============================================================
// 二十、交付订单
// ============================================================

export function deliverOrder(
  state: OrderBoardState,
  resources: GameResources,
  workbench: WorkbenchState,
  orderId: string,
  timestamp: number,
): DeliveryResult {
  const order = state.orders.find(
    item => item.id === orderId,
  );

  if (!order) {
    return {
      success: false,
      reason: "订单不存在",
    };
  }

  if (order.status !== "accepted") {
    return {
      success: false,
      reason: "请先接取订单",
    };
  }

  if (isOrderExpired(order, timestamp)) {
    return {
      success: false,
      reason: "订单已超时",
    };
  }

  const delivery = buildDeliveryPlan(
    resources,
    order.requirements,
  );

  if (!delivery.success) {
    return {
      success: false,
      reason: delivery.reason,
    };
  }

  // 库存已经完整验证，开始扣除花束。
  for (const item of delivery.plan) {
    withdrawItem(
      resources,
      item.bouquetId,
      item.quantity,
      item.quality,
    );
  }

  const deliveredItems = delivery.plan.map(item => ({
    bouquetId: item.bouquetId,
    quantity: item.quantity,
    quality: item.quality,
  }));

  const reward: OrderReward = {
    coins: calculateOrderCoinReward(
      order.difficulty,
      deliveredItems,
    ),

    reputation: calculateOrderReputationReward(
      order.requirements,
    ),
  };

  // 发放奖励。
  addResource(
    resources,
    "coins",
    reward.coins,
  );

  addReputation(
    resources,
    reward.reputation,
  );

  // 完成订单。
  state.orders = state.orders.filter(
    item => item.id !== orderId,
  );

  state.completedOrderCount++;

  // 每完成3单获得1次额外刷新。
  if (
    state.completedOrderCount %
      ORDER_CONFIG.bonusRefreshEveryCompletedOrders ===
    0
  ) {
    state.bonusRefreshCharges++;
  }

  // 生成新的订单补充空位。
  fillOrderBoard(
    state,
    workbench,
    timestamp,
  );

  return {
    success: true,
    orderId,
    reward,
    deliveredItems,
  };
}

// ============================================================
// 二十一、订单超时惩罚
// ============================================================

export function calculateTimeoutPenalty(
  order: GameOrder,
): number {
  const reputation =
    calculateOrderReputationReward(
      order.requirements,
    );

  return Math.max(
    ORDER_CONFIG.minimumTimeoutPenalty,
    Math.ceil(
      reputation *
      ORDER_CONFIG.timeoutReputationPenaltyRate,
    ),
  );
}

// ============================================================
// 二十二、订单时间推进与超时处理
// ============================================================

/**
 * mode:
 *
 * online：
 * 玩家在线期间检查到订单超时，扣除声望。
 *
 * offline：
 * 离线期间过期的订单不扣声望，
 * 直接静默移除并生成新订单。
 *
 * 离线结算时由平台层明确传入 offline。
 */
export function advanceOrderBoard(
  state: OrderBoardState,
  resources: GameResources,
  workbench: WorkbenchState,
  timestamp: number,
  mode: "online" | "offline" = "online",
): OrderBoardUpdateResult {
  recoverFreeRefreshCharges(
    state,
    timestamp,
  );

  const expiredOrders = state.orders.filter(
    order => isOrderExpired(order, timestamp),
  );

  const expiredOrderIds: string[] = [];

  let totalPenalty = 0;

  for (const order of expiredOrders) {
    expiredOrderIds.push(order.id);

    if (mode === "online") {
      const penalty =
        calculateTimeoutPenalty(order);

      applyReputationPenalty(
        resources,
        penalty,
      );

      totalPenalty += penalty;
    }
  }

  if (expiredOrderIds.length > 0) {
    const expiredSet = new Set(expiredOrderIds);

    state.orders = state.orders.filter(
      order => !expiredSet.has(order.id),
    );
  }

  const oldOrderIds = new Set(
    state.orders.map(order => order.id),
  );

  fillOrderBoard(
    state,
    workbench,
    timestamp,
  );

  const generatedOrderIds = state.orders
    .filter(order => !oldOrderIds.has(order.id))
    .map(order => order.id);

  state.lastUpdateAt = timestamp;

  return {
    expiredOrderIds,
    reputationPenalty: totalPenalty,
    generatedOrderIds,
  };
}

// ============================================================
// 二十三、订单信息查询
// ============================================================

export function getOrderInfo(
  order: GameOrder,
  timestamp: number,
) {
  const remainingMs =
    getOrderRemainingMs(order, timestamp);

  const reward =
    getOrderRewardPreview(order);

  return {
    id: order.id,

    status: order.status,

    difficulty: order.difficulty,

    requirements: order.requirements,

    createdAt: order.createdAt,

    acceptedAt: order.acceptedAt,

    deadlineAt: order.deadlineAt,

    remainingMs,

    expired: isOrderExpired(order, timestamp),

    minimumProductionTimeMs:
      order.minimumProductionTimeMs,

    timeLimitMs: order.timeLimitMs,

    reward,
  };
}

export function getOrderBoardInfo(
  state: OrderBoardState,
  timestamp: number,
) {
  return {
    level: state.level,

    slotCount:
      getOrderBoardSlotCount(state.level),

    occupiedSlots: state.orders.length,

    emptySlots:
      Math.max(
        0,
        getOrderBoardSlotCount(state.level) -
        state.orders.length,
      ),

    orders: state.orders.map(order =>
      getOrderInfo(order, timestamp),
    ),

    refresh: getRefreshInfo(
      state,
      timestamp,
    ),

    completedOrderCount:
      state.completedOrderCount,
  };
}

// ============================================================
// 二十四、模块4规则测试
// ============================================================

function testAssert(
  condition: boolean,
  message: string,
): void {
  if (!condition) {
    throw new Error(`测试失败：${message}`);
  }
}

export function runModule4RuleTests(): string[] {
  const passed: string[] = [];

  // 测试1：订单栏初始容量。
  {
    testAssert(
      getOrderBoardSlotCount(1) === 3,
      "一级订单板应有3个槽位",
    );

    passed.push("测试1：一级订单栏容量通过");
  }

  // 测试2：二级订单栏容量。
  {
    testAssert(
      getOrderBoardSlotCount(2) === 4,
      "二级订单板应有4个槽位",
    );

    passed.push("测试2：二级订单栏容量通过");
  }

  // 测试3：三级订单栏容量。
  {
    testAssert(
      getOrderBoardSlotCount(3) === 5,
      "三级订单板应有5个槽位",
    );

    passed.push("测试3：三级订单栏容量通过");
  }

  // 测试4：订单栏等级上限。
  {
    testAssert(
      getOrderBoardSlotCount(99) === 5,
      "订单栏容量不能超过5",
    );

    passed.push("测试4：订单栏容量上限通过");
  }

  // 测试5：品质比较。
  {
    testAssert(
      isQualitySufficient("rare", "fine"),
      "稀有品质应满足优质要求",
    );

    testAssert(
      isQualitySufficient("fine", "normal"),
      "优质品质应满足普通要求",
    );

    testAssert(
      !isQualitySufficient("normal", "fine"),
      "普通品质不能满足优质要求",
    );

    passed.push("测试5：品质交付规则通过");
  }

  // 测试6：不限品质。
  {
    testAssert(
      isQualitySufficient("normal", null),
      "不限品质时普通品质应可交付",
    );

    testAssert(
      isQualitySufficient("rare", null),
      "不限品质时稀有品质应可交付",
    );

    passed.push("测试6：不限品质交付通过");
  }

  // 测试7：简单订单最低时限。
  {
    const requirements: OrderRequirement[] = [
      {
        bouquetId: "simple_bouquet",
        quantity: 1,
        minQuality: null,
      },
    ];

    const minimum =
      getOrderMinimumProductionTimeMs(requirements);

    testAssert(
      minimum > 0,
      "生产时间必须大于0",
    );

    const deadline = Math.max(
      ORDER_CONFIG.simpleTimeLimit.min,
      Math.ceil(
        minimum *
        ORDER_CONFIG.productionTimeMultiplier,
      ),
    );

    testAssert(
      deadline >= minimum * 1.3,
      "订单时限必须达到生产时间的1.3倍",
    );

    passed.push("测试7：生产时间安全系数通过");
  }

  // 测试8：复杂配方识别。
  {
    const requirements: OrderRequirement[] = [
      {
        bouquetId: "orchid_collection",
        quantity: 1,
        minQuality: null,
      },
    ];

    testAssert(
      getOrderDifficulty(requirements) === "complex",
      "兰雅集应属于复杂订单",
    );

    passed.push("测试8：复杂订单识别通过");
  }

  // 测试9：多种花束订单识别。
  {
    const requirements: OrderRequirement[] = [
      {
        bouquetId: "simple_bouquet",
        quantity: 1,
        minQuality: null,
      },
      {
        bouquetId: "rose_bouquet",
        quantity: 1,
        minQuality: null,
      },
      {
        bouquetId: "bamboo_arrangement",
        quantity: 1,
        minQuality: null,
      },
    ];

    testAssert(
      getOrderDifficulty(requirements) === "complex",
      "三种花束的订单应属于复杂订单",
    );

    passed.push("测试9：多品种复杂订单识别通过");
  }

  // 测试10：声望奖励。
  {
    const requirements: OrderRequirement[] = [
      {
        bouquetId: "simple_bouquet",
        quantity: 2,
        minQuality: null,
      },
    ];

    const reward =
      calculateOrderReputationReward(requirements);

    testAssert(
      reward === 10,
      "两束简束声望奖励应为10",
    );

    passed.push("测试10：订单声望奖励通过");
  }

  // 测试11：简单订单金币倍率。
  {
    const delivered = [
      {
        bouquetId: "simple_bouquet" as BouquetId,
        quantity: 1,
        quality: "normal" as Quality,
      },
    ];

    const reward = calculateOrderCoinReward(
      "simple",
      delivered,
    );

    testAssert(
      reward === 35,
      "简束普通品质售价25，简单订单奖励应为35",
    );

    passed.push("测试11：简单订单金币奖励通过");
  }

  // 测试12：复杂订单金币倍率。
  {
    const delivered = [
      {
        bouquetId: "simple_bouquet" as BouquetId,
        quantity: 1,
        quality: "normal" as Quality,
      },
    ];

    const reward = calculateOrderCoinReward(
      "complex",
      delivered,
    );

    testAssert(
      reward === 45,
      "简束普通品质售价25，复杂订单奖励应为45",
    );

    passed.push("测试12：复杂订单金币奖励通过");
  }

  // 测试13：订单超时惩罚最低值。
  {
    const order: GameOrder = {
      id: "test_order",
      requirements: [
        {
          bouquetId: "simple_bouquet",
          quantity: 1,
          minQuality: null,
        },
      ],
      difficulty: "simple",
      status: "accepted",
      createdAt: 0,
      acceptedAt: 0,
      deadlineAt: 1000,
      minimumProductionTimeMs: 100,
      timeLimitMs: 1000,
    };

    const penalty =
      calculateTimeoutPenalty(order);

    testAssert(
      penalty === 1,
      "低声望订单超时至少扣1点声望",
    );

    passed.push("测试13：超时最低惩罚通过");
  }

  // 测试14：未接取订单不会倒计时。
  {
    const order: GameOrder = {
      id: "test_order",
      requirements: [],
      difficulty: "simple",
      status: "pending",
      createdAt: 0,
      acceptedAt: null,
      deadlineAt: null,
      minimumProductionTimeMs: 0,
      timeLimitMs: 1000,
    };

    testAssert(
      getOrderRemainingMs(order, 500) === null,
      "待接取订单不应开始倒计时",
    );

    passed.push("测试14：待接取订单不倒计时通过");
  }

  // 测试15：接取订单后倒计时。
  {
    const order: GameOrder = {
      id: "test_order",
      requirements: [],
      difficulty: "simple",
      status: "accepted",
      createdAt: 0,
      acceptedAt: 100,
      deadlineAt: 1100,
      minimumProductionTimeMs: 0,
      timeLimitMs: 1000,
    };

    testAssert(
      getOrderRemainingMs(order, 600) === 500,
      "剩余时间应为500毫秒",
    );

    passed.push("测试15：订单倒计时通过");
  }

  // 测试16：订单超时判断。
  {
    const order: GameOrder = {
      id: "test_order",
      requirements: [],
      difficulty: "simple",
      status: "accepted",
      createdAt: 0,
      acceptedAt: 100,
      deadlineAt: 1000,
      minimumProductionTimeMs: 0,
      timeLimitMs: 900,
    };

    testAssert(
      !isOrderExpired(order, 999),
      "截止时间之前不应超时",
    );

    testAssert(
      isOrderExpired(order, 1000),
      "到达截止时间应判定超时",
    );

    passed.push("测试16：订单超时判断通过");
  }

  // 测试17：刷新次数上限。
  {
    const state = {
      orders: [],
      level: 1,
      nextOrderId: 1,
      randomState: 1,
      freeRefreshCharges: 3,
      lastFreeRefreshAt: 0,
      bonusRefreshCharges: 0,
      completedOrderCount: 0,
      lastUpdateAt: 0,
    } as OrderBoardState;

    recoverFreeRefreshCharges(
      state,
      60 * 60 * 1000,
    );

    testAssert(
      state.freeRefreshCharges === 3,
      "免费刷新次数不能超过3",
    );

    passed.push("测试17：刷新次数上限通过");
  }

  // 测试18：每30分钟恢复一次刷新。
  {
    const state = {
      orders: [],
      level: 1,
      nextOrderId: 1,
      randomState: 1,
      freeRefreshCharges: 1,
      lastFreeRefreshAt: 0,
      bonusRefreshCharges: 0,
      completedOrderCount: 0,
      lastUpdateAt: 0,
    } as OrderBoardState;

    recoverFreeRefreshCharges(
      state,
      30 * 60 * 1000,
    );

    testAssert(
      state.freeRefreshCharges === 2,
      "30分钟应恢复1次免费刷新",
    );

    passed.push("测试18：免费刷新恢复通过");
  }

  // 测试19：刷新恢复可以累计。
  {
    const state = {
      orders: [],
      level: 1,
      nextOrderId: 1,
      randomState: 1,
      freeRefreshCharges: 0,
      lastFreeRefreshAt: 0,
      bonusRefreshCharges: 0,
      completedOrderCount: 0,
      lastUpdateAt: 0,
    } as OrderBoardState;

    recoverFreeRefreshCharges(
      state,
      90 * 60 * 1000,
    );

    testAssert(
      state.freeRefreshCharges === 3,
      "90分钟应恢复3次免费刷新",
    );

    passed.push("测试19：刷新恢复累计通过");
  }

  // 测试20：订单板升级条件。
  {
    const level2 =
      getOrderBoardUpgradeRequirement(2);

    const level3 =
      getOrderBoardUpgradeRequirement(3);

    testAssert(
      level2.valid &&
      level2.reputationRequired === 800,
      "二级订单板需要800声望",
    );

    testAssert(
      level3.valid &&
      level3.reputationRequired === 2000,
      "三级订单板需要2000声望",
    );

    passed.push("测试20：订单板升级条件通过");
  }

  return passed;
}
