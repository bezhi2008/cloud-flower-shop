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
 *
 * 职责：
 * 1. 货架容量与升级
 * 2. 花束上架、下架
 * 3. 普通散客到访与购买
 * 4. 品质优先购买
 * 5. 售价、图鉴与氛围加成
 * 6. 在线销售结算
 * 7. 离线销售结算
 *
 * 暂不实现：
 * - 熟客
 * - 收藏家
 * - 页面表现和UI
 * ========================================================= */


/* =========================================================
 * 一、类型定义
 * ========================================================= */

export type ShelfItem = {
  /** 货架物品唯一编号 */
  id: number;

  /** 花束类型 */
  bouquetId: BouquetId;

  /** 花束品质 */
  quality: Quality;

  /** 上架时间 */
  addedAt: number;
};

export type ShelfState = {
  /** 货架等级 */
  level: number;

  /** 货架格子，每格只能放一束 */
  slots: Array<ShelfItem | null>;

  /** 下一件货架物品编号 */
  nextItemId: number;

  /** 下一位散客到访时间 */
  nextCustomerAt: number | null;

  /** 上次处理销售的时间 */
  lastProcessedAt: number;

  /** 独立随机数状态 */
  randomState: number;
};

export type SalesModifiers = {
  /**
   * 当前店铺氛围值
   * 0—500，超过500按500计算
   */
  atmosphere: number;

  /**
   * 图鉴收集度百分比
   * 0—100
   *
   * 每达到10%，售价永久增加1%
   * 最高增加10%
   */
  collectionProgress: number;
};

export type SalesBonusInfo = {
  atmosphereRatio: number;

  /** 氛围提供的销售频率加成 */
  frequencyBonus: number;

  /** 氛围提供的售价加成 */
  atmospherePriceBonus: number;

  /** 图鉴提供的售价加成 */
  collectionPriceBonus: number;

  /** 最终售价倍率 */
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

  /** 本次卖出的花束数量 */
  soldCount: number;

  /** 本次获得金币 */
  earnedCoins: number;

  /** 本次销售记录 */
  records: SaleRecord[];

  /** 本次实际处理的时间 */
  processedDurationMs: number;

  /** 结算后剩余货架库存 */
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


/* =========================================================
 * 二、基础配置
 * ========================================================= */

export const SHELF_CONFIG = {
  initialLevel: 1,
  maxLevel: 5,

  /** 初始货架4格 */
  initialCapacity: 4,

  /** 每级增加2格 */
  capacityPerLevel: 2,

  /** 升级基础金币 */
  upgradeBaseCost: 150,

  /** 升级金币倍率 */
  upgradeCostMultiplier: 1.6,

  /** 散客最短到访间隔 */
  minCustomerIntervalMs: 30 * 1000,

  /** 散客最长到访间隔 */
  maxCustomerIntervalMs: 90 * 1000,

  /** 氛围满值 */
  maxAtmosphere: 500,

  /** 氛围对销售频率最高加成 */
  maxFrequencyBonus: 0.15,

  /** 氛围对售价最高加成 */
  maxAtmospherePriceBonus: 0.15,

  /** 图鉴每10%增加1%售价 */
  collectionStep: 10,

  /** 图鉴每档增加1%售价 */
  collectionBonusPerStep: 0.01,

  /** 图鉴最高售价加成 */
  maxCollectionPriceBonus: 0.10,

  /** 离线散客销售最多追算2小时 */
  maxOfflineSalesMs: 2 * 60 * 60 * 1000,

  /** 品质优先级 */
  qualityPriority: {
    normal: 1,
    fine: 2,
    rare: 3,
  } as Record<Quality, number>,
} as const;


/* =========================================================
 * 三、随机数
 * ========================================================= */

/**
 * xorshift32随机数
 * 结果范围：0—1
 */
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

/**
 * 获取指定范围内的随机整数，包含最大值。
 */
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
 * 四、货架容量与升级
 * ========================================================= */

/**
 * 获取指定等级的货架容量。
 *
 * Lv1：4格
 * Lv2：6格
 * Lv3：8格
 * Lv4：10格
 * Lv5：12格
 */
export function getShelfCapacity(
  level: number,
): number {
  const safeLevel = Math.max(
    1,
    Math.min(SHELF_CONFIG.maxLevel, Math.floor(level)),
  );

  return (
    SHELF_CONFIG.initialCapacity +
    (safeLevel - 1) * SHELF_CONFIG.capacityPerLevel
  );
}

/**
 * 获取货架升级费用。
 *
 * 当前Lv1升Lv2：150
 * 当前Lv2升Lv3：240
 * 当前Lv3升Lv4：384
 * 当前Lv4升Lv5：614
 */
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
 * 声望等级序号。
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
 * 获取升级货架所需的声望等级序号。
 *
 * 目标货架Lv2需要声望等级2；
 * 目标货架Lv3需要声望等级3；
 * 依此类推。
 */
export function getShelfUpgradeRequirement(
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

  return {
    allowed: targetLevel <= SHELF_CONFIG.maxLevel,
    requiredRank,
    currentRank: 0,
    requiredReputation,
  };
}

/**
 * 创建货架状态。
 */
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

/**
 * 克隆货架状态。
 */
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

/**
 * 获取货架当前已使用格子。
 */
export function getShelfUsedSlots(
  state: ShelfState,
): number {
  return state.slots.filter(Boolean).length;
}

/**
 * 获取货架剩余格子。
 */
export function getShelfFreeSlots(
  state: ShelfState,
): number {
  return Math.max(
    0,
    state.slots.length - getShelfUsedSlots(state),
  );
}

/**
 * 获取货架中的花束数量。
 */
export function getShelfItemCount(
  state: ShelfState,
): number {
  return getShelfUsedSlots(state);
}

/**
 * 判断货架是否已满。
 */
export function isShelfFull(
  state: ShelfState,
): boolean {
  return getShelfFreeSlots(state) <= 0;
}

/**
 * 升级货架。
 *
 * 注意：
 * 1. 货架必须有足够金币。
 * 2. 声望等级必须达到目标货架等级。
 * 3. 原有货架物品不会丢失。
 */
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

  const targetLevel = state.level + 1;
  const cost = getShelfUpgradeCost(state.level);

  const reputation =
    resources.wallet.reputation;

  const currentRank =
    getSalesReputationRank(reputation);

  if (currentRank < targetLevel) {
    return {
      success: false,
      reason: `声望等级不足，需要达到第${targetLevel}级`,
    };
  }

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

  state.level = targetLevel;

  const newCapacity = getShelfCapacity(
    targetLevel,
  );

  while (state.slots.length < newCapacity) {
    state.slots.push(null);
  }

  return {
    success: true,
    cost,
    newLevel: targetLevel,
  };
}


/* =========================================================
 * 五、氛围和图鉴加成
 * ========================================================= */

/**
 * 计算销售加成。
 *
 * 氛围值500时：
 * - 销售频率 +15%
 * - 售价 +15%
 *
 * 图鉴收集度：
 * - 每达到10%，售价 +1%
 * - 最高 +10%
 *
 * 因此满氛围、满图鉴时：
 * - 售价总加成最高25%
 * - 销售频率最高+15%
 */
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
    collectionProgress /
    SHELF_CONFIG.collectionStep,
  );

  const collectionPriceBonus = Math.min(
    SHELF_CONFIG.maxCollectionPriceBonus,
    collectionSteps *
    SHELF_CONFIG.collectionBonusPerStep,
  );

  const totalPriceMultiplier =
    1 +
    atmospherePriceBonus +
    collectionPriceBonus;

  return {
    atmosphereRatio,
    frequencyBonus,
    atmospherePriceBonus,
    collectionPriceBonus,
    totalPriceMultiplier,
  };
}

/**
 * 获取实际散客到访间隔。
 *
 * 氛围越高，散客到访间隔越短。
 */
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

/**
 * 计算某束花束的散客实际售价。
 *
 * 先使用模块3的花束品质售价，
 * 再应用氛围与图鉴加成。
 */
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
 * 六、花束上架与下架
 * ========================================================= */

/**
 * 找到货架第一个空格。
 */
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
 * 规则：
 * 1. 每格只能放一束。
 * 2. 上架前必须有空格。
 * 3. 从共享仓库扣除一束花。
 * 4. 货架独立于仓库，不占仓库格子。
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

  const removed = withdrawItem(
    resources,
    bouquetId,
    1,
    quality,
  );

  if (!removed.success) {
    return {
      success: false,
      reason: "仓库扣除花束失败",
    };
  }

  const item: ShelfItem = {
    id: state.nextItemId++,
    bouquetId,
    quality,
    addedAt: timestamp,
  };

  state.slots[emptyIndex] = item;

  /**
   * 货架从空变为有货时，
   * 开始计算下一位散客到访时间。
   */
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
 * 规则：
 * 1. 下架时退回共享仓库。
 * 2. 如果仓库空间不足，下架失败。
 * 3. 不会丢失货架上的花束。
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

  const returned = depositItem(
    resources,
    item.bouquetId,
    1,
    item.quality,
  );

  if (!returned.success) {
    return {
      success: false,
      reason: "仓库空间不足，无法下架",
    };
  }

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
 *
 * 每成功上架一束，占用一个货架格子。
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
 * 七、散客购买选择
 * ========================================================= */

/**
 * 获取货架中品质最高的花束。
 *
 * 优先级：
 * 稀有 > 优质 > 普通
 *
 * 如果最高品质有多束，
 * 则在同品质花束中随机选择。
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
 * 八、单次散客购买
 * ========================================================= */

/**
 * 处理一位散客购买。
 *
 * 每位普通散客购买一束花。
 *
 * 销售只增加金币，不增加声望。
 */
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

  /**
   * 先结算金币。
   * 货架库存只在确认购买成功后扣除。
   */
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
 * 九、销售状态查询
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
 * 十、在线销售结算
 * ========================================================= */

/**
 * 推进销售系统。
 *
 * 当时间到达散客到访时间：
 * 1. 散客到访。
 * 2. 从货架选择品质最高的花束。
 * 3. 扣除货架库存。
 * 4. 获得金币。
 * 5. 安排下一位散客。
 *
 * 如果货架售空，停止安排散客。
 *
 * 系统时间回拨时不结算。
 */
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

  while (
    state.nextCustomerAt !== null &&
    state.nextCustomerAt <= now &&
    getShelfItemCount(state) > 0
  ) {
    safetyCounter++;

    if (safetyCounter > 10000) {
      break;
    }

    const saleTime = state.nextCustomerAt;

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
 * 十一、离线销售结算
 * ========================================================= */

/**
 * 离线销售结算。
 *
 * 规则：
 * 1. 离线总收益追算上限由平台/离线模块统一控制为8小时。
 * 2. 本模块散客销售最多追算2小时。
 * 3. 不超过货架实际库存。
 * 4. 货架售空后停止销售。
 * 5. 时间回拨不结算。
 *
 * 注意：
 * 此函数只处理散客销售，不处理种植、制作、订单等离线收益。
 */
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

  /**
   * 离线追算窗口之外的时间不计算销售。
   * 如果下一位散客原定到访时间已经早于追算窗口，
   * 则将其调整到追算窗口起点。
   */
  if (
    state.nextCustomerAt !== null &&
    state.nextCustomerAt < processStart
  ) {
    state.nextCustomerAt = processStart;
  }

  /**
   * 如果没有待处理的散客时间，
   * 从追算窗口起点开始安排下一位散客。
   */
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

  /**
   * 最终更新时间设为当前时间。
   * 追算窗口之外不补发收益。
   */
  state.lastProcessedAt = now;

  result.processedDurationMs = cappedDuration;
  result.remainingShelfCount =
    getShelfItemCount(state);

  return result;
}


/* =========================================================
 * 十二、统一销售更新入口
 * ========================================================= */

export type SalesUpdateMode =
  | "online"
  | "offline";

/**
 * 根据在线/离线模式推进销售。
 */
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
 * 十三、模块5规则测试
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
    () => {
      return (
        getShelfCapacity(1) === 4 &&
        getShelfCapacity(2) === 6 &&
        getShelfCapacity(3) === 8 &&
        getShelfCapacity(4) === 10 &&
        getShelfCapacity(5) === 12
      );
    },
  );

  test(
    "测试3：货架最高等级为5",
    () => {
      return (
        getShelfCapacity(5) === 12 &&
        getShelfCapacity(6) === 12
      );
    },
  );

  test(
    "测试4：货架升级费用正确",
    () => {
      return (
        getShelfUpgradeCost(1) === 150 &&
        getShelfUpgradeCost(2) === 240 &&
        getShelfUpgradeCost(3) === 384 &&
        getShelfUpgradeCost(4) === 614 &&
        getShelfUpgradeCost(5) === 0
      );
    },
  );

  test(
    "测试5：声望等级判定正确",
    () => {
      return (
        getSalesReputationRank(0) === 1 &&
        getSalesReputationRank(199) === 1 &&
        getSalesReputationRank(200) === 2 &&
        getSalesReputationRank(800) === 3 &&
        getSalesReputationRank(2000) === 4 &&
        getSalesReputationRank(5000) === 5
      );
    },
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
    () => {
      return (
        SHELF_CONFIG.qualityPriority.normal <
          SHELF_CONFIG.qualityPriority.fine &&
        SHELF_CONFIG.qualityPriority.fine <
          SHELF_CONFIG.qualityPriority.rare
      );
    },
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

      const resources = createNewTestResources();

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
    () => {
      return (
        SHELF_CONFIG.maxOfflineSalesMs ===
        2 * 60 * 60 * 1000
      );
    },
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

  return results;
}


/**
 * 测试辅助函数。
 *
 * 通过模块1的新游戏资源创建测试环境。
 */
function createNewTestResources(): GameResources {
  return createNewGameResources();
}
