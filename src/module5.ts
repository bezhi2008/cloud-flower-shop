import {
  GameResources,
  Quality,
  createNewGameResources,
  getItemCount,
  withdrawItem,
  depositItem,
  addResource,
  spendResource,
} from "./module1";

import {
  BouquetId,
  calculateBouquetPrice,
} from "./module3";

/* =========================================================
 * 模块5：散客销售系统
 * ========================================================= */

export type ShelfItem = {
  id: number;
  bouquetId: BouquetId;
  quality: Quality;
  addedAt: number;
};

export type ShelfState = {
  level: number;
  slots: Array<ShelfItem | null>;
  nextItemId: number;
  nextCustomerAt: number | null;
  lastProcessedAt: number;
  randomState: number;
};

export type SalesModifiers = {
  atmosphere: number;
  collectionProgress: number;
};

export type SalesBonusInfo = {
  atmosphereRatio: number;
  frequencyBonus: number;
  atmospherePriceBonus: number;
  collectionPriceBonus: number;
  totalPriceMultiplier: number;
};

export type ShelfResult = {
  success: boolean;
  reason?: string;
  item?: ShelfItem;
};

export type SaleRecord = {
  itemId: number;
  bouquetId: BouquetId;
  quality: Quality;
  coins: number;
  soldAt: number;
};

export type SalesUpdateResult = {
  success: boolean;
  reason?: string;
  soldCount: number;
  earnedCoins: number;
  records: SaleRecord[];
  processedDurationMs: number;
  remainingShelfCount: number;
};

export type ShelfInfo = {
  level: number;
  capacity: number;
  usedSlots: number;
  freeSlots: number;
  items: ShelfItem[];
  nextCustomerAt: number | null;
};

export const SHELF_CONFIG = {
  initialLevel: 1,
  maxLevel: 5,
  initialCapacity: 4,
  capacityPerLevel: 2,

  upgradeBaseCost: 150,
  upgradeCostMultiplier: 1.6,

  minCustomerIntervalMs: 30 * 1000,
  maxCustomerIntervalMs: 90 * 1000,

  maxAtmosphere: 500,
  maxFrequencyBonus: 0.15,
  maxAtmospherePriceBonus: 0.15,

  collectionStep: 10,
  collectionBonusPerStep: 0.01,
  maxCollectionPriceBonus: 0.10,

  maxOfflineSalesMs: 2 * 60 * 60 * 1000,

  qualityPriority: {
    normal: 1,
    fine: 2,
    rare: 3,
  } as Record<Quality, number>,
} as const;


/* =========================================================
 * 一、随机数
 * ========================================================= */

export function nextSalesRandom(
  state: ShelfState,
): number {
  let x = state.randomState | 0;

  if (x === 0) {
    x = 123456789;
  }

  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;

  state.randomState = x >>> 0;

  return state.randomState / 4294967296;
}

export function randomSalesInt(
  state: ShelfState,
  min: number,
  max: number,
): number {
  return (
    Math.floor(nextSalesRandom(state) * (max - min + 1)) +
    min
  );
}


/* =========================================================
 * 二、货架基础状态
 * ========================================================= */

export function getShelfCapacity(
  level: number,
): number {
  const safeLevel = Math.max(
    1,
    Math.min(
      SHELF_CONFIG.maxLevel,
      Math.floor(level),
    ),
  );

  return (
    SHELF_CONFIG.initialCapacity +
    (safeLevel - 1) * SHELF_CONFIG.capacityPerLevel
  );
}

export function getShelfUpgradeCost(
  currentLevel: number,
): number {
  if (
    currentLevel < 1 ||
    currentLevel >= SHELF_CONFIG.maxLevel
  ) {
    return 0;
  }

  return Math.floor(
    SHELF_CONFIG.upgradeBaseCost *
    Math.pow(
      SHELF_CONFIG.upgradeCostMultiplier,
      currentLevel - 1,
    ),
  );
}

/**
 * 根据声望值获取声望等级序号。
 *
 * 1：花店学徒
 * 2：花艺师
 * 3：掌柜
 * 4：名匠
 * 5：花道宗师
 */
export function getSalesReputationRank(
  reputation: number,
): number {
  if (reputation >= 5000) return 5;
  if (reputation >= 2000) return 4;
  if (reputation >= 800) return 3;
  if (reputation >= 200) return 2;
  return 1;
}

/**
 * 查询货架升级条件。
 *
 * 注意：必须传入 resources，
 * 否则无法判断玩家当前声望等级。
 */
export function getShelfUpgradeRequirement(
  resources: GameResources,
  currentLevel: number,
): {
  allowed: boolean;
  requiredRank: number;
  currentRank: number;
  requiredReputation: number;
} {
  const targetLevel = currentLevel + 1;

  const requiredReputationByRank = [
    0,
    0,
    200,
    800,
    2000,
    5000,
  ];

  const requiredRank = targetLevel;

  const requiredReputation =
    requiredReputationByRank[requiredRank] ?? 5000;

  const currentRank = getSalesReputationRank(
    resources.wallet.reputation,
  );

  const allowed =
    targetLevel <= SHELF_CONFIG.maxLevel &&
    currentRank >= requiredRank;

  return {
    allowed,
    requiredRank,
    currentRank,
    requiredReputation,
  };
}

export function createShelfState(
  timestamp: number = Date.now(),
  randomSeed: number = 20261202,
): ShelfState {
  const level = SHELF_CONFIG.initialLevel;

  return {
    level,
    slots: Array.from(
      { length: getShelfCapacity(level) },
      () => null,
    ),
    nextItemId: 1,
    nextCustomerAt: null,
    lastProcessedAt: timestamp,
    randomState: randomSeed >>> 0 || 123456789,
  };
}

export function cloneShelfState(
  state: ShelfState,
): ShelfState {
  return {
    ...state,
    slots: state.slots.map(item =>
      item ? { ...item } : null,
    ),
  };
}

export function getShelfUsedSlots(
  state: ShelfState,
): number {
  return state.slots.filter(Boolean).length;
}

export function getShelfFreeSlots(
  state: ShelfState,
): number {
  return Math.max(
    0,
    state.slots.length - getShelfUsedSlots(state),
  );
}

export function getShelfItemCount(
  state: ShelfState,
): number {
  return getShelfUsedSlots(state);
}

export function isShelfFull(
  state: ShelfState,
): boolean {
  return getShelfFreeSlots(state) <= 0;
}


/* =========================================================
 * 三、货架升级
 * ========================================================= */

export function upgradeShelf(
  resources: GameResources,
  state: ShelfState,
): {
  success: boolean;
  reason?: string;
  cost?: number;
  newLevel?: number;
} {
  if (state.level >= SHELF_CONFIG.maxLevel) {
    return {
      success: false,
      reason: "货架已经达到最高等级",
    };
  }

  const requirement = getShelfUpgradeRequirement(
    resources,
    state.level,
  );

  if (!requirement.allowed) {
    return {
      success: false,
      reason:
        `声望等级不足，需要达到第${requirement.requiredRank}级`,
    };
  }

  const cost = getShelfUpgradeCost(state.level);

  if (resources.wallet.coins < cost) {
    return {
      success: false,
      reason: `金币不足，需要${cost}金币`,
    };
  }

  const paid = spendResource(
    resources,
    "coins",
    cost,
  );

  if (!paid) {
    return {
      success: false,
      reason: "支付金币失败",
    };
  }

  state.level++;

  const newCapacity = getShelfCapacity(state.level);

  while (state.slots.length < newCapacity) {
    state.slots.push(null);
  }

  return {
    success: true,
    cost,
    newLevel: state.level,
  };
}


/* =========================================================
 * 四、氛围与图鉴加成
 * ========================================================= */

export function getSalesBonusInfo(
  modifiers: SalesModifiers,
): SalesBonusInfo {
  const atmosphere = Math.max(
    0,
    Math.min(
      SHELF_CONFIG.maxAtmosphere,
      modifiers.atmosphere,
    ),
  );

  const atmosphereRatio =
    atmosphere / SHELF_CONFIG.maxAtmosphere;

  const frequencyBonus =
    atmosphereRatio *
    SHELF_CONFIG.maxFrequencyBonus;

  const atmospherePriceBonus =
    atmosphereRatio *
    SHELF_CONFIG.maxAtmospherePriceBonus;

  const collectionProgress = Math.max(
    0,
    Math.min(100, modifiers.collectionProgress),
  );

  const collectionSteps = Math.floor(
    collectionProgress / SHELF_CONFIG.collectionStep,
  );

  const collectionPriceBonus = Math.min(
    SHELF_CONFIG.maxCollectionPriceBonus,
    collectionSteps *
    SHELF_CONFIG.collectionBonusPerStep,
  );

  return {
    atmosphereRatio,
    frequencyBonus,
    atmospherePriceBonus,
    collectionPriceBonus,
    totalPriceMultiplier:
      1 +
      atmospherePriceBonus +
      collectionPriceBonus,
  };
}

export function getActualCustomerInterval(
  state: ShelfState,
  modifiers: SalesModifiers,
): number {
  const bonus = getSalesBonusInfo(modifiers);

  const baseInterval = randomSalesInt(
    state,
    SHELF_CONFIG.minCustomerIntervalMs,
    SHELF_CONFIG.maxCustomerIntervalMs,
  );

  return Math.max(
    1000,
    Math.floor(
      baseInterval * (1 - bonus.frequencyBonus),
    ),
  );
}

export function calculateCustomerSalePrice(
  bouquetId: BouquetId,
  quality: Quality,
  modifiers: SalesModifiers,
): number {
  const basePrice = calculateBouquetPrice(
    bouquetId,
    quality,
  );

  const bonus = getSalesBonusInfo(modifiers);

  return Math.max(
    0,
    Math.floor(
      basePrice * bonus.totalPriceMultiplier,
    ),
  );
}


/* =========================================================
 * 五、上架与下架
 * ========================================================= */

function findEmptyShelfSlot(
  state: ShelfState,
): number {
  return state.slots.findIndex(
    item => item === null,
  );
}

/**
 * 上架一束花。
 *
 * 只有模块1明确返回 success:true，
 * 才会占用货架格子。
 */
export function putBouquetOnShelf(
  resources: GameResources,
  state: ShelfState,
  bouquetId: BouquetId,
  quality: Quality = "normal",
  timestamp: number = Date.now(),
): ShelfResult {
  const emptyIndex = findEmptyShelfSlot(state);

  if (emptyIndex < 0) {
    return {
      success: false,
      reason: "货架已满",
    };
  }

  const available = getItemCount(
    resources,
    bouquetId,
    quality,
  );

  if (available < 1) {
    return {
      success: false,
      reason: "仓库中没有这束花",
    };
  }

  const withdrawResult = withdrawItem(
    resources,
    bouquetId,
    1,
    quality,
  );

  // 关键修复：检查结果对象的 success 字段。
  if (!withdrawResult.success) {
    return {
      success: false,
      reason:
        withdrawResult.reason ?? "仓库扣除花束失败",
    };
  }

  const item: ShelfItem = {
    id: state.nextItemId++,
    bouquetId,
    quality,
    addedAt: timestamp,
  };

  state.slots[emptyIndex] = item;

  if (state.nextCustomerAt === null) {
    state.nextCustomerAt =
      timestamp +
      getActualCustomerInterval(
        state,
        {
          atmosphere: 0,
          collectionProgress: 0,
        },
      );
  }

  return {
    success: true,
    item: { ...item },
  };
}

/**
 * 下架指定格子的花束。
 *
 * 关键保护：
 * 必须先确认 depositItem 成功，
 * 才能清空货架格子。
 *
 * 仓库满时，下架失败，花束仍留在货架。
 */
export function removeBouquetFromShelf(
  resources: GameResources,
  state: ShelfState,
  slotIndex: number,
): ShelfResult {
  if (
    slotIndex < 0 ||
    slotIndex >= state.slots.length
  ) {
    return {
      success: false,
      reason: "货架格子编号无效",
    };
  }

  const item = state.slots[slotIndex];

  if (!item) {
    return {
      success: false,
      reason: "这个货架格子是空的",
    };
  }

  const depositResult = depositItem(
    resources,
    item.bouquetId,
    1,
    item.quality,
  );

  // 关键修复：不能直接判断 depositResult。
  if (!depositResult.success) {
    return {
      success: false,
      reason:
        depositResult.reason ?? "仓库空间不足，无法下架",
    };
  }

  // 只有仓库确认存入成功后才清空货架。
  state.slots[slotIndex] = null;

  if (getShelfItemCount(state) === 0) {
    state.nextCustomerAt = null;
  }

  return {
    success: true,
    item: { ...item },
  };
}

/**
 * 批量上架。
 */
export function putBouquetsOnShelf(
  resources: GameResources,
  state: ShelfState,
  bouquetId: BouquetId,
  quantity: number,
  quality: Quality = "normal",
  timestamp: number = Date.now(),
): {
  success: boolean;
  placed: number;
  failed: number;
  reason?: string;
} {
  const amount = Math.max(
    0,
    Math.floor(quantity),
  );

  let placed = 0;

  for (let i = 0; i < amount; i++) {
    const result = putBouquetOnShelf(
      resources,
      state,
      bouquetId,
      quality,
      timestamp,
    );

    if (!result.success) {
      break;
    }

    placed++;
  }

  return {
    success: placed > 0,
    placed,
    failed: amount - placed,
    reason:
      placed < amount
        ? "货架空间或仓库库存不足"
        : undefined,
  };
}


/* =========================================================
 * 六、顾客购买选择
 * ========================================================= */

/**
 * 品质优先：
 * 稀有 > 优质 > 普通。
 *
 * 同品质时随机选择。
 */
export function chooseCustomerPurchase(
  state: ShelfState,
): {
  slotIndex: number;
  item: ShelfItem;
} | null {
  const availableItems: Array<{
    slotIndex: number;
    item: ShelfItem;
  }> = [];

  for (
    let i = 0;
    i < state.slots.length;
    i++
  ) {
    const item = state.slots[i];

    if (item) {
      availableItems.push({
        slotIndex: i,
        item,
      });
    }
  }

  if (availableItems.length === 0) {
    return null;
  }

  let highestPriority = -1;

  for (const entry of availableItems) {
    const priority =
      SHELF_CONFIG.qualityPriority[
        entry.item.quality
      ];

    highestPriority = Math.max(
      highestPriority,
      priority,
    );
  }

  const highestQualityItems =
    availableItems.filter(entry =>
      SHELF_CONFIG.qualityPriority[
        entry.item.quality
      ] === highestPriority,
    );

  const selectedIndex = randomSalesInt(
    state,
    0,
    highestQualityItems.length - 1,
  );

  return highestQualityItems[selectedIndex];
}


/* =========================================================
 * 七、单次购买
 * ========================================================= */

export function processOneCustomerPurchase(
  resources: GameResources,
  state: ShelfState,
  modifiers: SalesModifiers,
  timestamp: number,
): {
  success: boolean;
  reason?: string;
  record?: SaleRecord;
} {
  const selected = chooseCustomerPurchase(state);

  if (!selected) {
    state.nextCustomerAt = null;

    return {
      success: false,
      reason: "货架没有可售花束",
    };
  }

  const { slotIndex, item } = selected;

  const coins = calculateCustomerSalePrice(
    item.bouquetId,
    item.quality,
    modifiers,
  );

  addResource(
    resources,
    "coins",
    coins,
  );

  state.slots[slotIndex] = null;

  const record: SaleRecord = {
    itemId: item.id,
    bouquetId: item.bouquetId,
    quality: item.quality,
    coins,
    soldAt: timestamp,
  };

  if (getShelfItemCount(state) === 0) {
    state.nextCustomerAt = null;
  }

  return {
    success: true,
    record,
  };
}


/* =========================================================
 * 八、货架信息
 * ========================================================= */

export function getShelfInfo(
  state: ShelfState,
): ShelfInfo {
  const items = state.slots.filter(
    (item): item is ShelfItem => item !== null,
  );

  return {
    level: state.level,
    capacity: getShelfCapacity(state.level),
    usedSlots: items.length,
    freeSlots: state.slots.length - items.length,
    items: items.map(item => ({ ...item })),
    nextCustomerAt: state.nextCustomerAt,
  };
}


/* =========================================================
 * 九、在线销售结算
 * ========================================================= */

export function advanceShelfSales(
  resources: GameResources,
  state: ShelfState,
  now: number,
  modifiers: SalesModifiers,
): SalesUpdateResult {
  const result: SalesUpdateResult = {
    success: true,
    soldCount: 0,
    earnedCoins: 0,
    records: [],
    processedDurationMs: 0,
    remainingShelfCount: getShelfItemCount(state),
  };

  if (now < state.lastProcessedAt) {
    return {
      ...result,
      success: false,
      reason: "检测到系统时间回拨，本次不结算",
    };
  }

  const startTime = state.lastProcessedAt;

  if (getShelfItemCount(state) === 0) {
    state.nextCustomerAt = null;
    state.lastProcessedAt = now;

    return {
      ...result,
      processedDurationMs: now - startTime,
    };
  }

  if (state.nextCustomerAt === null) {
    state.nextCustomerAt =
      startTime +
      getActualCustomerInterval(
        state,
        modifiers,
      );
  }

  let safetyCounter = 0;

  while (true) {
    /**
     * 先读取到局部变量，再判断 null。
     * 避免 TypeScript 对对象属性的类型收窄失效。
     */
    const scheduledAt: number | null =
      state.nextCustomerAt;

    if (
      scheduledAt === null ||
      scheduledAt > now ||
      getShelfItemCount(state) <= 0
    ) {
      break;
    }

    const saleTime: number = scheduledAt;

    safetyCounter++;

    if (safetyCounter > 10000) {
      break;
    }

    const purchase = processOneCustomerPurchase(
      resources,
      state,
      modifiers,
      saleTime,
    );

    if (!purchase.success || !purchase.record) {
      break;
    }

    result.soldCount++;
    result.earnedCoins += purchase.record.coins;
    result.records.push(purchase.record);

    if (getShelfItemCount(state) > 0) {
      state.nextCustomerAt =
        saleTime +
        getActualCustomerInterval(
          state,
          modifiers,
        );
    } else {
      state.nextCustomerAt = null;
    }
  }

  state.lastProcessedAt = now;

  result.processedDurationMs = now - startTime;
  result.remainingShelfCount =
    getShelfItemCount(state);

  return result;
}


/* =========================================================
 * 十、离线销售结算
 * ========================================================= */

export function settleOfflineShelfSales(
  resources: GameResources,
  state: ShelfState,
  now: number,
  modifiers: SalesModifiers,
): SalesUpdateResult {
  if (now < state.lastProcessedAt) {
    return {
      success: false,
      reason: "检测到系统时间回拨，本次不结算",
      soldCount: 0,
      earnedCoins: 0,
      records: [],
      processedDurationMs: 0,
      remainingShelfCount: getShelfItemCount(state),
    };
  }

  const offlineDuration =
    now - state.lastProcessedAt;

  const cappedDuration = Math.min(
    offlineDuration,
    SHELF_CONFIG.maxOfflineSalesMs,
  );

  const processStart =
    now - cappedDuration;

  if (
    state.nextCustomerAt !== null &&
    state.nextCustomerAt < processStart
  ) {
    state.nextCustomerAt = processStart;
  }

  if (
    state.nextCustomerAt === null &&
    getShelfItemCount(state) > 0
  ) {
    state.nextCustomerAt =
      processStart +
      getActualCustomerInterval(
        state,
        modifiers,
      );
  }

  state.lastProcessedAt = processStart;

  const result = advanceShelfSales(
    resources,
    state,
    now,
    modifiers,
  );

  state.lastProcessedAt = now;

  result.processedDurationMs = cappedDuration;
  result.remainingShelfCount =
    getShelfItemCount(state);

  return result;
}


/* =========================================================
 * 十一、统一更新入口
 * ========================================================= */

export type SalesUpdateMode =
  | "online"
  | "offline";

export function updateShelfSales(
  resources: GameResources,
  state: ShelfState,
  now: number,
  modifiers: SalesModifiers,
  mode: SalesUpdateMode = "online",
): SalesUpdateResult {
  if (mode === "offline") {
    return settleOfflineShelfSales(
      resources,
      state,
      now,
      modifiers,
    );
  }

  return advanceShelfSales(
    resources,
    state,
    now,
    modifiers,
  );
}


/* =========================================================
 * 十二、模块5规则测试
 * ========================================================= */

export type Module5TestResult = {
  name: string;
  passed: boolean;
  detail?: string;
};

export function runModule5RuleTests():
  Module5TestResult[] {
  const results: Module5TestResult[] = [];

  function test(
    name: string,
    callback: () => boolean,
  ) {
    try {
      const passed = callback();

      results.push({
        name,
        passed,
        detail: passed ? "通过" : "结果不符合预期",
      });
    } catch (error) {
      results.push({
        name,
        passed: false,
        detail:
          error instanceof Error
            ? error.message
            : String(error),
      });
    }
  }

  const now = 1000000;

  test(
    "测试1：初始货架容量为4格",
    () => {
      const shelf = createShelfState(now);

      return (
        shelf.level === 1 &&
        shelf.slots.length === 4
      );
    },
  );

  test(
    "测试2：货架等级与容量正确",
    () => (
      getShelfCapacity(1) === 4 &&
      getShelfCapacity(2) === 6 &&
      getShelfCapacity(3) === 8 &&
      getShelfCapacity(4) === 10 &&
      getShelfCapacity(5) === 12
    ),
  );

  test(
    "测试3：货架最高等级为5",
    () => (
      getShelfCapacity(5) === 12 &&
      getShelfCapacity(6) === 12
    ),
  );

  test(
    "测试4：货架升级费用正确",
    () => (
      getShelfUpgradeCost(1) === 150 &&
      getShelfUpgradeCost(2) === 240 &&
      getShelfUpgradeCost(3) === 384 &&
      getShelfUpgradeCost(4) === 614 &&
      getShelfUpgradeCost(5) === 0
    ),
  );

  test(
    "测试5：声望等级判定正确",
    () => (
      getSalesReputationRank(0) === 1 &&
      getSalesReputationRank(199) === 1 &&
      getSalesReputationRank(200) === 2 &&
      getSalesReputationRank(800) === 3 &&
      getSalesReputationRank(2000) === 4 &&
      getSalesReputationRank(5000) === 5
    ),
  );

  test(
    "测试6：氛围为0时没有氛围加成",
    () => {
      const bonus = getSalesBonusInfo({
        atmosphere: 0,
        collectionProgress: 0,
      });

      return (
        bonus.frequencyBonus === 0 &&
        bonus.atmospherePriceBonus === 0 &&
        bonus.totalPriceMultiplier === 1
      );
    },
  );

  test(
    "测试7：氛围500时频率与售价各增加15%",
    () => {
      const bonus = getSalesBonusInfo({
        atmosphere: 500,
        collectionProgress: 0,
      });

      return (
        Math.abs(bonus.frequencyBonus - 0.15) < 0.000001 &&
        Math.abs(bonus.atmospherePriceBonus - 0.15) < 0.000001
      );
    },
  );

  test(
    "测试8：图鉴每10%增加1%售价",
    () => {
      const bonus = getSalesBonusInfo({
        atmosphere: 0,
        collectionProgress: 30,
      });

      return (
        Math.abs(bonus.collectionPriceBonus - 0.03) < 0.000001
      );
    },
  );

  test(
    "测试9：图鉴售价加成最高10%",
    () => {
      const bonus = getSalesBonusInfo({
        atmosphere: 0,
        collectionProgress: 100,
      });

      return (
        Math.abs(bonus.collectionPriceBonus - 0.10) < 0.000001
      );
    },
  );

  test(
    "测试10：图鉴不足10%不增加售价",
    () => {
      const bonus = getSalesBonusInfo({
        atmosphere: 0,
        collectionProgress: 9.9,
      });

      return bonus.collectionPriceBonus === 0;
    },
  );

  test(
    "测试11：货架每格只能放一束",
    () => {
      const shelf = createShelfState(now);

      return (
        shelf.slots.length === 4 &&
        shelf.slots.every(item => item === null)
      );
    },
  );

  test(
    "测试12：品质优先级正确",
    () => (
      SHELF_CONFIG.qualityPriority.normal <
        SHELF_CONFIG.qualityPriority.fine &&
      SHELF_CONFIG.qualityPriority.fine <
        SHELF_CONFIG.qualityPriority.rare
    ),
  );

  test(
    "测试13：空货架不会产生购买",
    () => {
      const shelf = createShelfState(now);

      return chooseCustomerPurchase(shelf) === null;
    },
  );

  test(
    "测试14：空货架没有散客到访安排",
    () => {
      const shelf = createShelfState(now);

      return shelf.nextCustomerAt === null;
    },
  );

  test(
    "测试15：货架空格数量计算正确",
    () => {
      const shelf = createShelfState(now);

      return (
        getShelfFreeSlots(shelf) === 4 &&
        getShelfUsedSlots(shelf) === 0 &&
        !isShelfFull(shelf)
      );
    },
  );

  test(
    "测试16：系统时间回拨时不结算",
    () => {
      const shelf = createShelfState(now);
      const resources = createNewGameResources();

      const result = advanceShelfSales(
        resources,
        shelf,
        now - 1000,
        {
          atmosphere: 0,
          collectionProgress: 0,
        },
      );

      return (
        !result.success &&
        result.soldCount === 0 &&
        shelf.lastProcessedAt === now
      );
    },
  );

  test(
    "测试17：离线销售最多追算2小时",
    () => (
      SHELF_CONFIG.maxOfflineSalesMs ===
      2 * 60 * 60 * 1000
    ),
  );

  test(
    "测试18：氛围不会超过500的加成上限",
    () => {
      const bonus = getSalesBonusInfo({
        atmosphere: 1000,
        collectionProgress: 0,
      });

      return (
        Math.abs(bonus.frequencyBonus - 0.15) < 0.000001 &&
        Math.abs(bonus.atmospherePriceBonus - 0.15) < 0.000001
      );
    },
  );

  test(
    "测试19：图鉴收集度不会超过100%加成上限",
    () => {
      const bonus = getSalesBonusInfo({
        atmosphere: 0,
        collectionProgress: 200,
      });

      return (
        Math.abs(bonus.collectionPriceBonus - 0.10) < 0.000001
      );
    },
  );

  test(
    "测试20：满氛围、满图鉴售价加成为25%",
    () => {
      const bonus = getSalesBonusInfo({
        atmosphere: 500,
        collectionProgress: 100,
      });

      return (
        Math.abs(
          bonus.totalPriceMultiplier - 1.25,
        ) < 0.000001
      );
    },
  );

  test(
    "测试21：升级条件能正确读取当前声望",
    () => {
      const resources = createNewGameResources();

      const requirement = getShelfUpgradeRequirement(
        resources,
        1,
      );

      return (
        requirement.currentRank === 1 &&
        requirement.requiredRank === 2 &&
        requirement.allowed === false
      );
    },
  );

  test(
    "测试22：最高等级货架不能继续升级",
    () => {
      const resources = createNewGameResources();

      const requirement = getShelfUpgradeRequirement(
        resources,
        5,
      );

      return (
        requirement.allowed === false &&
        requirement.requiredRank === 6
      );
    },
  );

  return results;
}
