/**
 * 《云间花铺》模块 1：资源数据结构与仓库规则
 * Version: 1.0
 *
 * 包含：
 * 1. 资源账户
 * 2. 共享仓库
 * 3. 独立种子袋
 * 4. 仓库升级
 * 5. 新手礼包
 * 6. 库存存取与空间检查
 * 7. 声望等级及声望惩罚保护
 * 8. 基础测试用例
 */

// ============================================================
// 一、基础类型
// ============================================================

export type ItemCategory =
  | "flower"       // 花材
  | "packaging"    // 包装材料
  | "bouquet";     // 花束

export type Quality =
  | "normal"       // 普通
  | "fine"         // 优质
  | "rare";        // 稀有

export type ReputationRank =
  | "apprentice"
  | "florist"
  | "shopkeeper"
  | "master"
  | "grandmaster";

export interface ItemDefinition {
  id: string;
  name: string;
  category: ItemCategory;
  qualityTracked: boolean;
}

export interface InventoryStack {
  itemId: string;
  quality: Quality;
  quantity: number;
}

export interface SeedBag {
  [seedId: string]: number;
}

export interface ResourceWallet {
  coins: number;
  dew: number;
  reputation: number;
}

export interface Warehouse {
  level: number;
  capacity: number;
  stacks: InventoryStack[];
}

export interface GameResources {
  wallet: ResourceWallet;
  warehouse: Warehouse;
  seedBag: SeedBag;
}

// ============================================================
// 二、基础配置
// ============================================================

export const RESOURCE_CONFIG = {
  initialCoins: 60,
  initialDew: 0,
  initialReputation: 0,

  initialWarehouseLevel: 1,
  initialWarehouseCapacity: 60,

  warehouseMaxLevel: 9,
  warehouseCapacityPerLevel: 30,
  warehouseBaseUpgradeCost: 60,
  warehouseUpgradeCostMultiplier: 1.6,

  stackLimit: 20,

  // 种子袋独立于共享仓库。
  // 当前策划案没有规定种子袋容量，因此暂不限制数量。
} as const;

// ============================================================
// 三、物品配置
// ============================================================

export const ITEM_CONFIG: Record<string, ItemDefinition> = {
  // ------------------------
  // 花材
  // ------------------------

  daisy: {
    id: "daisy",
    name: "雏菊花材",
    category: "flower",
    qualityTracked: true,
  },

  rose: {
    id: "rose",
    name: "玫瑰花材",
    category: "flower",
    qualityTracked: true,
  },

  orchid: {
    id: "orchid",
    name: "兰花花材",
    category: "flower",
    qualityTracked: true,
  },

  winter_plum: {
    id: "winter_plum",
    name: "寒梅花材",
    category: "flower",
    qualityTracked: true,
  },

  green_bamboo: {
    id: "green_bamboo",
    name: "青竹材料",
    category: "flower",
    qualityTracked: true,
  },

  // ------------------------
  // 包装材料
  // ------------------------

  wrapping_paper: {
    id: "wrapping_paper",
    name: "包装纸",
    category: "packaging",
    qualityTracked: false,
  },

  ribbon: {
    id: "ribbon",
    name: "丝带",
    category: "packaging",
    qualityTracked: false,
  },

  premium_paper: {
    id: "premium_paper",
    name: "高级纸",
    category: "packaging",
    qualityTracked: false,
  },

  // ------------------------
  // 花束
  // ------------------------

  simple_bouquet: {
    id: "simple_bouquet",
    name: "简束",
    category: "bouquet",
    qualityTracked: true,
  },

  rose_bouquet: {
    id: "rose_bouquet",
    name: "玫瑰束",
    category: "bouquet",
    qualityTracked: true,
  },

  orchid_collection: {
    id: "orchid_collection",
    name: "兰雅集",
    category: "bouquet",
    qualityTracked: true,
  },

  winter_plum_arrangement: {
    id: "winter_plum_arrangement",
    name: "寒梅清供",
    category: "bouquet",
    qualityTracked: true,
  },

  bamboo_arrangement: {
    id: "bamboo_arrangement",
    name: "青竹小景",
    category: "bouquet",
    qualityTracked: true,
  },
};

// ============================================================
// 四、种子配置
// ============================================================

export const SEED_CONFIG = {
  daisy_seed: {
    id: "daisy_seed",
    name: "雏菊种子",
  },

  rose_seed: {
    id: "rose_seed",
    name: "玫瑰种子",
  },

  orchid_seed: {
    id: "orchid_seed",
    name: "兰花种子",
  },

  winter_plum_seed: {
    id: "winter_plum_seed",
    name: "寒梅种子",
  },

  bamboo_seed: {
    id: "bamboo_seed",
    name: "青竹种子",
  },
} as const;

// ============================================================
// 五、声望等级配置
// ============================================================

export const REPUTATION_CONFIG: {
  rank: ReputationRank;
  name: string;
  threshold: number;
}[] = [
  {
    rank: "apprentice",
    name: "学徒",
    threshold: 0,
  },
  {
    rank: "florist",
    name: "花艺师",
    threshold: 200,
  },
  {
    rank: "shopkeeper",
    name: "掌柜",
    threshold: 800,
  },
  {
    rank: "master",
    name: "名匠",
    threshold: 2000,
  },
  {
    rank: "grandmaster",
    name: "花道宗师",
    threshold: 5000,
  },
];

// ============================================================
// 六、工具函数
// ============================================================

function assertPositiveInteger(
  value: number,
  name: string,
): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name}必须是大于0的整数`);
  }
}

function cloneStacks(
  stacks: InventoryStack[],
): InventoryStack[] {
  return stacks.map(stack => ({ ...stack }));
}

export function cloneResources(
  resources: GameResources,
): GameResources {
  return {
    wallet: { ...resources.wallet },

    warehouse: {
      level: resources.warehouse.level,
      capacity: resources.warehouse.capacity,
      stacks: cloneStacks(resources.warehouse.stacks),
    },

    seedBag: { ...resources.seedBag },
  };
}

export function getReputationInfo(reputation: number) {
  let current = REPUTATION_CONFIG[0];

  for (const rank of REPUTATION_CONFIG) {
    if (reputation >= rank.threshold) {
      current = rank;
    }
  }

  const index = REPUTATION_CONFIG.findIndex(
    rank => rank.rank === current.rank,
  );

  const next = REPUTATION_CONFIG[index + 1] ?? null;

  return {
    rank: current.rank,
    name: current.name,
    threshold: current.threshold,
    nextRank: next?.name ?? null,
    nextThreshold: next?.threshold ?? null,
  };
}

export function getWarehouseCapacity(level: number): number {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > RESOURCE_CONFIG.warehouseMaxLevel
  ) {
    throw new Error("仓库等级不合法");
  }

  return (
    RESOURCE_CONFIG.initialWarehouseCapacity +
    (level - 1) * RESOURCE_CONFIG.warehouseCapacityPerLevel
  );
}

// ============================================================
// 七、初始化资源
// ============================================================

export function createNewGameResources(): GameResources {
  const resources: GameResources = {
    wallet: {
      coins: RESOURCE_CONFIG.initialCoins,
      dew: RESOURCE_CONFIG.initialDew,
      reputation: RESOURCE_CONFIG.initialReputation,
    },

    warehouse: {
      level: RESOURCE_CONFIG.initialWarehouseLevel,
      capacity: RESOURCE_CONFIG.initialWarehouseCapacity,
      stacks: [],
    },

    seedBag: {},
  };

  // 新手礼包：
  // 金币60、雏菊种子6、雏菊花材6、包装纸4。
  addSeed(resources, "daisy_seed", 6);

  const flowerResult = depositItem(
    resources,
    "daisy",
    6,
    "normal",
  );

  const paperResult = depositItem(
    resources,
    "wrapping_paper",
    4,
  );

  if (!flowerResult.success || !paperResult.success) {
    throw new Error("新手礼包初始化失败");
  }

  return resources;
}

// ============================================================
// 八、仓库查询
// ============================================================

export function getWarehouseUsedSlots(
  resources: GameResources,
): number {
  return resources.warehouse.stacks.length;
}

export function getWarehouseFreeSlots(
  resources: GameResources,
): number {
  return Math.max(
    0,
    resources.warehouse.capacity -
      getWarehouseUsedSlots(resources),
  );
}

export function isWarehouseFull(
  resources: GameResources,
): boolean {
  return (
    getWarehouseUsedSlots(resources) >=
    resources.warehouse.capacity
  );
}

export function getItemCount(
  resources: GameResources,
  itemId: string,
  quality?: Quality,
): number {
  const definition = ITEM_CONFIG[itemId];

  if (!definition) {
    throw new Error(`未知物品：${itemId}`);
  }

  const targetQuality = definition.qualityTracked
    ? (quality ?? "normal")
    : "normal";

  return resources.warehouse.stacks
    .filter(stack =>
      stack.itemId === itemId &&
      stack.quality === targetQuality
    )
    .reduce((sum, stack) => sum + stack.quantity, 0);
}

export function getSeedCount(
  resources: GameResources,
  seedId: string,
): number {
  if (!(seedId in SEED_CONFIG)) {
    throw new Error(`未知种子：${seedId}`);
  }

  return resources.seedBag[seedId] ?? 0;
}

// ============================================================
// 九、仓库存入
// ============================================================

export interface InventoryOperationResult {
  success: boolean;
  reason?: string;
  added?: number;
  removed?: number;
}

/**
 * 存入共享仓库。
 *
 * 规则：
 * 1. 种子不能存入共享仓库。
 * 2. 同种同品质物品可以堆叠。
 * 3. 每格最多20个。
 * 4. 不同品质分开占格。
 * 5. 空间不足时整笔失败，不进行部分存入。
 */
export function depositItem(
  resources: GameResources,
  itemId: string,
  quantity: number,
  quality: Quality = "normal",
): InventoryOperationResult {
  assertPositiveInteger(quantity, "存入数量");

  const definition = ITEM_CONFIG[itemId];

  if (!definition) {
    return {
      success: false,
      reason: "未知物品",
    };
  }

  const actualQuality = definition.qualityTracked
    ? quality
    : "normal";

  const currentStacks = cloneStacks(
    resources.warehouse.stacks,
  );

  let remaining = quantity;

  // 先填充已有堆叠。
  for (const stack of currentStacks) {
    if (
      stack.itemId === itemId &&
      stack.quality === actualQuality &&
      stack.quantity < RESOURCE_CONFIG.stackLimit
    ) {
      const available =
        RESOURCE_CONFIG.stackLimit - stack.quantity;

      const amount = Math.min(remaining, available);

      stack.quantity += amount;
      remaining -= amount;

      if (remaining === 0) break;
    }
  }

  // 再计算需要的新格子。
  const newStackCount = Math.ceil(
    remaining / RESOURCE_CONFIG.stackLimit,
  );

  const freeSlots = getWarehouseFreeSlots(resources);

  if (newStackCount > freeSlots) {
    return {
      success: false,
      reason: "仓库空间不足",
    };
  }

  // 空间足够，创建新堆叠。
  while (remaining > 0) {
    const amount = Math.min(
      remaining,
      RESOURCE_CONFIG.stackLimit,
    );

    currentStacks.push({
      itemId,
      quality: actualQuality,
      quantity: amount,
    });

    remaining -= amount;
  }

  resources.warehouse.stacks = currentStacks;

  return {
    success: true,
    added: quantity,
  };
}

// ============================================================
// 十、仓库取出
// ============================================================

/**
 * 从共享仓库取出物品。
 *
 * 不同品质分别取出。
 * 如果数量不足，整笔失败，不进行部分取出。
 */
export function withdrawItem(
  resources: GameResources,
  itemId: string,
  quantity: number,
  quality: Quality = "normal",
): InventoryOperationResult {
  assertPositiveInteger(quantity, "取出数量");

  const definition = ITEM_CONFIG[itemId];

  if (!definition) {
    return {
      success: false,
      reason: "未知物品",
    };
  }

  const actualQuality = definition.qualityTracked
    ? quality
    : "normal";

  const available = getItemCount(
    resources,
    itemId,
    actualQuality,
  );

  if (available < quantity) {
    return {
      success: false,
      reason: "物品数量不足",
    };
  }

  const stacks = cloneStacks(
    resources.warehouse.stacks,
  );

  let remaining = quantity;

  for (let i = 0; i < stacks.length; i++) {
    const stack = stacks[i];

    if (
      stack.itemId !== itemId ||
      stack.quality !== actualQuality
    ) {
      continue;
    }

    const amount = Math.min(
      remaining,
      stack.quantity,
    );

    stack.quantity -= amount;
    remaining -= amount;

    if (remaining === 0) break;
  }

  // 删除空堆叠。
  resources.warehouse.stacks = stacks.filter(
    stack => stack.quantity > 0,
  );

  return {
    success: true,
    removed: quantity,
  };
}

// ============================================================
// 十一、种子袋操作
// ============================================================

/**
 * 种子独立存储，不占共享仓库格子。
 */
export function addSeed(
  resources: GameResources,
  seedId: string,
  quantity: number,
): InventoryOperationResult {
  assertPositiveInteger(quantity, "种子数量");

  if (!(seedId in SEED_CONFIG)) {
    return {
      success: false,
      reason: "未知种子",
    };
  }

  resources.seedBag[seedId] =
    (resources.seedBag[seedId] ?? 0) + quantity;

  return {
    success: true,
    added: quantity,
  };
}

export function removeSeed(
  resources: GameResources,
  seedId: string,
  quantity: number,
): InventoryOperationResult {
  assertPositiveInteger(quantity, "种子数量");

  if (!(seedId in SEED_CONFIG)) {
    return {
      success: false,
      reason: "未知种子",
    };
  }

  const current = resources.seedBag[seedId] ?? 0;

  if (current < quantity) {
    return {
      success: false,
      reason: "种子数量不足",
    };
  }

  resources.seedBag[seedId] = current - quantity;

  if (resources.seedBag[seedId] === 0) {
    delete resources.seedBag[seedId];
  }

  return {
    success: true,
    removed: quantity,
  };
}

// ============================================================
// 十二、金币、花露、声望操作
// ============================================================

export type WalletResource =
  | "coins"
  | "dew"
  | "reputation";

export function addResource(
  resources: GameResources,
  type: WalletResource,
  amount: number,
): void {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("资源增加数量不合法");
  }

  resources.wallet[type] += amount;
}

/**
 * 消耗金币或花露。
 * 声望不通过普通消费接口扣除。
 */
export function spendResource(
  resources: GameResources,
  type: "coins" | "dew",
  amount: number,
): boolean {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("资源消耗数量不合法");
  }

  if (resources.wallet[type] < amount) {
    return false;
  }

  resources.wallet[type] -= amount;

  return true;
}

/**
 * 增加声望。
 */
export function addReputation(
  resources: GameResources,
  amount: number,
): void {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("声望增加数量不合法");
  }

  resources.wallet.reputation += amount;
}

/**
 * 声望惩罚。
 *
 * 策划案规定：
 * 在线订单超时扣除该单声望的20%，至少1点；
 * 但不能低于当前等级下限。
 *
 * 此函数接收已经计算好的惩罚值。
 */
export function applyReputationPenalty(
  resources: GameResources,
  penalty: number,
): number {
  if (!Number.isFinite(penalty) || penalty < 0) {
    throw new Error("声望惩罚数值不合法");
  }

  const currentReputation =
    resources.wallet.reputation;

  const currentRank =
    getReputationInfo(currentReputation);

  const minimumReputation =
    currentRank.threshold;

  const actualPenalty = Math.min(
    penalty,
    currentReputation - minimumReputation,
  );

  resources.wallet.reputation -= actualPenalty;

  return actualPenalty;
}

// ============================================================
// 十三、仓库升级
// ============================================================

export interface WarehouseUpgradeResult {
  success: boolean;
  reason?: string;
  newLevel?: number;
  newCapacity?: number;
  cost?: number;
  requiredReputation?: number;
}

/**
 * 升级费用：
 * 基础成本 × 1.6^(当前等级-1)
 *
 * 当前实现使用向上取整，确保金币为整数。
 */
export function getWarehouseUpgradeCost(
  currentLevel: number,
): number {
  if (
    currentLevel < 1 ||
    currentLevel >= RESOURCE_CONFIG.warehouseMaxLevel
  ) {
    throw new Error("仓库无法继续升级");
  }

  return Math.ceil(
    RESOURCE_CONFIG.warehouseBaseUpgradeCost *
    Math.pow(
      RESOURCE_CONFIG.warehouseUpgradeCostMultiplier,
      currentLevel - 1,
    ),
  );
}

/**
 * 仓库升级声望要求：
 * 目标等级 n，需要达到 ceil(n / 2) 对应的声望等级。
 */
export function getWarehouseUpgradeRequirement(
  targetLevel: number,
): number {
  if (
    targetLevel < 2 ||
    targetLevel > RESOURCE_CONFIG.warehouseMaxLevel
  ) {
    throw new Error("目标仓库等级不合法");
  }

  const requiredRankIndex = Math.ceil(targetLevel / 2);

  return REPUTATION_CONFIG[requiredRankIndex].threshold;
}

export function upgradeWarehouse(
  resources: GameResources,
): WarehouseUpgradeResult {
  const currentLevel = resources.warehouse.level;

  if (
    currentLevel >= RESOURCE_CONFIG.warehouseMaxLevel
  ) {
    return {
      success: false,
      reason: "仓库已达到最高等级",
    };
  }

  const targetLevel = currentLevel + 1;

  const cost = getWarehouseUpgradeCost(currentLevel);

  const requiredReputation =
    getWarehouseUpgradeRequirement(targetLevel);

  if (
    resources.wallet.reputation <
    requiredReputation
  ) {
    return {
      success: false,
      reason: "声望等级不足",
      requiredReputation,
    };
  }

  if (resources.wallet.coins < cost) {
    return {
      success: false,
      reason: "金币不足",
      cost,
    };
  }

  resources.wallet.coins -= cost;

  resources.warehouse.level = targetLevel;

  resources.warehouse.capacity =
    getWarehouseCapacity(targetLevel);

  return {
    success: true,
    newLevel: targetLevel,
    newCapacity: resources.warehouse.capacity,
    cost,
  };
}

// ============================================================
// 十四、收获入库接口
// ============================================================

/**
 * 种植系统以后调用此函数。
 *
 * 如果仓库空间不足：
 * - 不扣除作物
 * - 不增加仓库物品
 * - 返回失败
 *
 * 种植系统收到失败结果后，应保留成熟作物，
 * 等玩家腾出空间后再允许收获。
 */
export function harvestToWarehouse(
  resources: GameResources,
  flowerId: string,
  quantity: number,
  quality: Quality,
): InventoryOperationResult {
  const definition = ITEM_CONFIG[flowerId];

  if (!definition || definition.category !== "flower") {
    return {
      success: false,
      reason: "不是有效的花材",
    };
  }

  return depositItem(
    resources,
    flowerId,
    quantity,
    quality,
  );
}

// ============================================================
// 十五、制作完成入库接口
// ============================================================

/**
 * 工作台以后调用此函数。
 *
 * 如果仓库空间不足：
 * - 不删除工作台成品
 * - 不推进该队列
 * - 返回失败
 *
 * 工作台系统应保留成品，腾出空间后重新尝试。
 */
export function productionToWarehouse(
  resources: GameResources,
  bouquetId: string,
  quantity: number,
  quality: Quality,
): InventoryOperationResult {
  const definition = ITEM_CONFIG[bouquetId];

  if (!definition || definition.category !== "bouquet") {
    return {
      success: false,
      reason: "不是有效的花束",
    };
  }

  return depositItem(
    resources,
    bouquetId,
    quantity,
    quality,
  );
}

// ============================================================
// 十六、模块 1 测试用例
// ============================================================

function assertEqual<T>(
  actual: T,
  expected: T,
  message: string,
): void {
  if (actual !== expected) {
    throw new Error(
      `${message}：期望 ${expected}，实际 ${actual}`,
    );
  }
}

function assertTrue(
  value: boolean,
  message: string,
): void {
  if (!value) {
    throw new Error(message);
  }
}

export function runModule1Tests(): string[] {
  const passed: string[] = [];

  // 测试1：新游戏初始化。
  {
    const game = createNewGameResources();

    assertEqual(game.wallet.coins, 60, "初始金币");
    assertEqual(game.wallet.dew, 0, "初始花露");
    assertEqual(game.wallet.reputation, 0, "初始声望");

    assertEqual(
      game.warehouse.capacity,
      60,
      "初始仓库容量",
    );

    assertEqual(
      getSeedCount(game, "daisy_seed"),
      6,
      "新手礼包雏菊种子",
    );

    assertEqual(
      getItemCount(game, "daisy", "normal"),
      6,
      "新手礼包雏菊花材",
    );

    assertEqual(
      getItemCount(game, "wrapping_paper"),
      4,
      "新手礼包包装纸",
    );

    passed.push("测试1：新游戏初始化通过");
  }

  // 测试2：种子不占仓库格子。
  {
    const game = createNewGameResources();

    const before = getWarehouseUsedSlots(game);

    addSeed(game, "rose_seed", 100);

    const after = getWarehouseUsedSlots(game);

    assertEqual(
      before,
      after,
      "种子不应该占用仓库格子",
    );

    assertEqual(
      getSeedCount(game, "rose_seed"),
      100,
      "种子数量",
    );

    passed.push("测试2：独立种子袋通过");
  }

  // 测试3：同种同品质堆叠。
  {
    const game = createNewGameResources();

    const result = depositItem(
      game,
      "daisy",
      14,
      "normal",
    );

    assertTrue(result.success, "雏菊存入失败");

    assertEqual(
      getItemCount(game, "daisy", "normal"),
      20,
      "普通雏菊总数",
    );

    assertEqual(
      getWarehouseUsedSlots(game),
      2,
      "普通雏菊堆叠格数",
    );

    passed.push("测试3：20个物品堆叠上限通过");
  }

  // 测试4：不同品质必须分格。
  {
    const game = createNewGameResources();

    depositItem(game, "daisy", 5, "fine");

    assertEqual(
      getWarehouseUsedSlots(game),
      2,
      "不同品质应该占用不同格子",
    );

    passed.push("测试4：品质独立堆叠通过");
  }

  // 测试5：空间不足时整笔存入失败。
  {
    const game = createNewGameResources();

    // 构造满仓状态。
    game.warehouse.stacks = [];

    for (let i = 0; i < 60; i++) {
      game.warehouse.stacks.push({
        itemId: "daisy",
        quality: "normal",
        quantity: 1,
      });
    }

    const beforeCount = getItemCount(
      game,
      "wrapping_paper",
    );

    const result = depositItem(
      game,
      "wrapping_paper",
      1,
    );

    assertEqual(
      result.success,
      false,
      "满仓后存入应失败",
    );

    assertEqual(
      getItemCount(game, "wrapping_paper"),
      beforeCount,
      "失败操作不能改变库存",
    );

    passed.push("测试5：满仓保护通过");
  }

  // 测试6：取出物品后释放仓库格子。
  {
    const game = createNewGameResources();

    const result = withdrawItem(
      game,
      "daisy",
      6,
      "normal",
    );

    assertTrue(result.success, "取出失败");

    assertEqual(
      getWarehouseUsedSlots(game),
      1,
      "取出雏菊后剩余仓库格数",
    );

    assertEqual(
      getItemCount(game, "daisy", "normal"),
      0,
      "取出后雏菊数量",
    );

    passed.push("测试6：取出与释放格子通过");
  }

  // 测试7：金币不足不能消费。
  {
    const game = createNewGameResources();

    const result = spendResource(
      game,
      "coins",
      100,
    );

    assertEqual(result, false, "金币不足应消费失败");

    assertEqual(
      game.wallet.coins,
      60,
      "金币不足时余额不变",
    );

    passed.push("测试7：金币消费保护通过");
  }

  // 测试8：声望等级识别。
  {
    const game = createNewGameResources();

    addReputation(game, 200);

    const info = getReputationInfo(
      game.wallet.reputation,
    );

    assertEqual(
      info.name,
      "花艺师",
      "200声望对应等级",
    );

    passed.push("测试8：声望等级识别通过");
  }

  // 测试9：声望惩罚不能跌破当前等级下限。
  {
    const game = createNewGameResources();

    addReputation(game, 250);

    const actualPenalty = applyReputationPenalty(
      game,
      100,
    );

    assertEqual(
      actualPenalty,
      50,
      "实际扣除声望",
    );

    assertEqual(
      game.wallet.reputation,
      200,
      "声望不能低于当前等级下限",
    );

    passed.push("测试9：声望等级保护通过");
  }

  // 测试10：仓库升级。
  {
    const game = createNewGameResources();

    addReputation(game, 200);

    const result = upgradeWarehouse(game);

    assertTrue(result.success, "仓库升级失败");

    assertEqual(
      game.warehouse.level,
      2,
      "仓库升级后的等级",
    );

    assertEqual(
      game.warehouse.capacity,
      90,
      "二级仓库容量",
    );

    assertEqual(
      game.wallet.coins,
      0,
      "升级后金币余额",
    );

    passed.push("测试10：仓库升级通过");
  }

  // 测试11：满仓不能丢失收获。
  {
    const game = createNewGameResources();

    game.warehouse.stacks = [];

    for (let i = 0; i < 60; i++) {
      game.warehouse.stacks.push({
        itemId: "daisy",
        quality: "normal",
        quantity: 1,
      });
    }

    const result = harvestToWarehouse(
      game,
      "daisy",
      2,
      "fine",
    );

    assertEqual(
      result.success,
      false,
      "满仓时收获入库应该失败",
    );

    assertEqual(
      getItemCount(game, "daisy", "fine"),
      0,
      "失败后不能凭空增加花材",
    );

    passed.push("测试11：收获满仓保护通过");
  }

  // 测试12：制作完成但仓库满时保留成品。
  {
    const game = createNewGameResources();

    game.warehouse.stacks = [];

    for (let i = 0; i < 60; i++) {
      game.warehouse.stacks.push({
        itemId: "daisy",
        quality: "normal",
        quantity: 1,
      });
    }

    const result = productionToWarehouse(
      game,
      "simple_bouquet",
      1,
      "normal",
    );

    assertEqual(
      result.success,
      false,
      "满仓时成品入库应该失败",
    );

    assertEqual(
      getItemCount(game, "simple_bouquet", "normal"),
      0,
      "失败时不应该入库",
    );

    passed.push("测试12：制作满仓保护通过");
  }

  return passed;
}
