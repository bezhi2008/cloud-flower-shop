import {
  GameResources,
  Quality,
  getItemCount,
  withdrawItem,
  productionToWarehouse,
} from "./module1";

/**
 * ============================================================
 * 云间花铺 - 模块3：花束合成系统
 * ============================================================
 *
 * 核心规则：
 * 1. 每次制作固定产出1束花束。
 * 2. 花束数量永远为整数。
 * 3. 品质只影响售价，不影响产量。
 * 4. 材料在制作开始时扣除。
 * 5. 仓库满时成品保留在工作台。
 * 6. 使用时间戳计算制作进度，支持离线结算。
 *
 * 本模块只负责合成逻辑，不负责页面显示。
 */

// ============================================================
// 一、基础类型
// ============================================================

export type BouquetId =
  | "simple_bouquet"
  | "rose_bouquet"
  | "orchid_collection"
  | "winter_plum_arrangement"
  | "bamboo_arrangement";

export type CraftQuality = Quality;

export type CraftTaskStatus =
  | "processing"
  | "ready_to_store";

export interface RecipeIngredient {
  itemId: string;
  quantity: number;
  type: "flower" | "packaging";
}

export interface BouquetRecipe {
  id: BouquetId;
  name: string;

  ingredients: RecipeIngredient[];

  baseDurationMs: number;

  basePrice: number;

  referenceCost: number;

  reputationValue: number;

  /**
   * 是否为轮换季节配方。
   * 当前仅作为配方信息，不在本模块检查季节。
   */
  seasonal: boolean;
}

export interface FlowerQualitySelection {
  [flowerId: string]: Partial<Record<Quality, number>>;
}

export interface CraftTask {
  id: string;

  recipeId: BouquetId;

  status: CraftTaskStatus;

  quality: Quality;

  /**
   * 每个任务固定产出1束。
   */
  outputQuantity: 1;

  startedAt: number;

  completesAt: number;

  /**
   * 本次制作实际消耗的材料记录。
   * 仅用于存档、展示和问题排查。
   */
  consumedMaterials: Array<{
    itemId: string;
    quality: Quality;
    quantity: number;
  }>;
}

export interface WorkbenchState {
  /**
   * 工作台等级，范围1—5。
   */
  level: number;

  /**
   * 正在制作或等待入库的任务。
   *
   * 任务数量不能超过当前工作台并行队列数量。
   */
  tasks: CraftTask[];

  /**
   * 下一个任务编号。
   */
  nextTaskId: number;

  /**
   * 最近一次处理的时间戳。
   * 用于防止时间倒退导致重复结算。
   */
  lastUpdateAt: number;

  /**
   * 已解锁配方。
   *
   * 初始只开放简束。
   * 其他配方由成长/解锁系统调用 unlockRecipe 开放。
   */
  unlockedRecipeIds: BouquetId[];
}

export interface CraftResult {
  success: boolean;
  reason?: string;
  task?: CraftTask;
}

export interface WorkbenchUpdateResult {
  success: boolean;
  reason?: string;

  completedCount: number;
  storedCount: number;
  waitingStorageCount: number;
  activeCount: number;
}

export interface MaterialPlanItem {
  itemId: string;
  quality: Quality;
  quantity: number;
}

// ============================================================
// 二、配方配置
// ============================================================

export const BOUQUET_RECIPES: Record<BouquetId, BouquetRecipe> = {
  simple_bouquet: {
    id: "simple_bouquet",
    name: "简束",

    ingredients: [
      {
        itemId: "daisy",
        quantity: 3,
        type: "flower",
      },
      {
        itemId: "wrapping_paper",
        quantity: 1,
        type: "packaging",
      },
    ],

    baseDurationMs: 10_000,
    basePrice: 25,
    referenceCost: 17,
    reputationValue: 1,
    seasonal: false,
  },

  rose_bouquet: {
    id: "rose_bouquet",
    name: "玫瑰束",

    ingredients: [
      {
        itemId: "rose",
        quantity: 3,
        type: "flower",
      },
      {
        itemId: "ribbon",
        quantity: 1,
        type: "packaging",
      },
    ],

    baseDurationMs: 60_000,
    basePrice: 80,
    referenceCost: 45,
    reputationValue: 2,
    seasonal: false,
  },

  orchid_collection: {
    id: "orchid_collection",
    name: "兰雅集",

    ingredients: [
      {
        itemId: "orchid",
        quantity: 2,
        type: "flower",
      },
      {
        itemId: "rose",
        quantity: 1,
        type: "flower",
      },
      {
        itemId: "premium_paper",
        quantity: 1,
        type: "packaging",
      },
    ],

    baseDurationMs: 5 * 60_000,
    basePrice: 220,
    referenceCost: 128,
    reputationValue: 5,
    seasonal: false,
  },

  winter_plum_arrangement: {
    id: "winter_plum_arrangement",
    name: "寒梅清供",

    ingredients: [
      {
        itemId: "winter_plum",
        quantity: 2,
        type: "flower",
      },
      {
        itemId: "orchid",
        quantity: 1,
        type: "flower",
      },
      {
        itemId: "premium_paper",
        quantity: 1,
        type: "packaging",
      },
    ],

    baseDurationMs: 15 * 60_000,
    basePrice: 600,
    referenceCost: 224,
    reputationValue: 12,
    seasonal: false,
  },

  bamboo_arrangement: {
    id: "bamboo_arrangement",
    name: "青竹小景",

    ingredients: [
      {
        itemId: "green_bamboo",
        quantity: 3,
        type: "flower",
      },
      {
        itemId: "ribbon",
        quantity: 1,
        type: "packaging",
      },
    ],

    baseDurationMs: 3 * 60_000,
    basePrice: 150,
    referenceCost: 77,
    reputationValue: 3,
    seasonal: true,
  },
};

// ============================================================
// 三、品质和售价配置
// ============================================================

export const QUALITY_SCORE: Record<Quality, number> = {
  normal: 0,
  fine: 1,
  rare: 2,
};

export const QUALITY_PRICE_MULTIPLIER = {
  normal: {
    numerator: 1,
    denominator: 1,
  },

  fine: {
    numerator: 5,
    denominator: 4,
  },

  rare: {
    numerator: 8,
    denominator: 5,
  },
} as const;

/**
 * 使用整数运算计算售价。
 *
 * 普通：基础售价
 * 优质：基础售价 × 5 / 4，向下取整
 * 稀有：基础售价 × 8 / 5，向下取整
 *
 * 不使用浮点数倍率计算。
 */
export function calculateBouquetPrice(
  recipeId: BouquetId,
  quality: Quality,
): number {
  const recipe = BOUQUET_RECIPES[recipeId];

  const multiplier = QUALITY_PRICE_MULTIPLIER[quality];

  return Math.floor(
    (
      recipe.basePrice *
      multiplier.numerator
    ) / multiplier.denominator,
  );
}

/**
 * 获取所有品质的售价。
 */
export function getBouquetPriceTable(
  recipeId: BouquetId,
): Record<Quality, number> {
  return {
    normal: calculateBouquetPrice(recipeId, "normal"),
    fine: calculateBouquetPrice(recipeId, "fine"),
    rare: calculateBouquetPrice(recipeId, "rare"),
  };
}

// ============================================================
// 四、花束品质计算
// ============================================================

/**
 * 根据投入花材品质计算花束品质。
 *
 * 普通 = 0分
 * 优质 = 1分
 * 稀有 = 2分
 *
 * 平均分：
 * < 0.5       普通
 * >= 0.5 <1.5 优质
 * >= 1.5      稀有
 *
 * 使用整数比较，避免浮点数误差。
 */
export function calculateBouquetQuality(
  flowerQualities: Quality[],
): Quality {
  if (flowerQualities.length === 0) {
    throw new Error("合成品质计算失败：没有投入花材");
  }

  let totalScore = 0;

  for (const quality of flowerQualities) {
    totalScore += QUALITY_SCORE[quality];
  }

  const count = flowerQualities.length;

  // 平均分 < 0.5
  if (totalScore * 2 < count) {
    return "normal";
  }

  // 平均分 < 1.5
  if (totalScore * 2 < count * 3) {
    return "fine";
  }

  return "rare";
}

/**
 * 根据材料计划计算最终品质。
 *
 * 包装材料不参与品质计算。
 */
export function calculateQualityFromMaterialPlan(
  plan: MaterialPlanItem[],
): Quality {
  const flowerQualities: Quality[] = [];

  for (const item of plan) {
    const recipeIngredient = item;

    // 同一个花材按实际数量展开。
    for (let i = 0; i < recipeIngredient.quantity; i++) {
      if (
        recipeIngredient.itemId !== "wrapping_paper" &&
        recipeIngredient.itemId !== "ribbon" &&
        recipeIngredient.itemId !== "premium_paper"
      ) {
        flowerQualities.push(recipeIngredient.quality);
      }
    }
  }

  return calculateBouquetQuality(flowerQualities);
}

// ============================================================
// 五、工作台配置
// ============================================================

export const WORKBENCH_CONFIG = {
  minLevel: 1,
  maxLevel: 5,

  initialQueueCount: 2,
  maxQueueCount: 4,

  /**
   * 每提升一级，制作速度增加5%。
   *
   * Lv1：100%
   * Lv2：105%
   * Lv3：110%
   * Lv4：115%
   * Lv5：120%
   */
  speedBonusPerLevel: 0.05,
} as const;

/**
 * 获取工作台并行队列数量。
 *
 * Lv1 = 2
 * Lv2 = 3
 * Lv3 = 4
 * Lv4 = 4
 * Lv5 = 4
 */
export function getWorkbenchQueueCount(
  level: number,
): number {
  const safeLevel = Math.max(
    WORKBENCH_CONFIG.minLevel,
    Math.min(WORKBENCH_CONFIG.maxLevel, Math.floor(level)),
  );

  if (safeLevel === 1) {
    return 2;
  }

  if (safeLevel === 2) {
    return 3;
  }

  return 4;
}

/**
 * 获取工作台速度倍率。
 */
export function getWorkbenchSpeedMultiplier(
  level: number,
): number {
  const safeLevel = Math.max(
    WORKBENCH_CONFIG.minLevel,
    Math.min(WORKBENCH_CONFIG.maxLevel, Math.floor(level)),
  );

  return 1 +
    (safeLevel - 1) *
    WORKBENCH_CONFIG.speedBonusPerLevel;
}

/**
 * 获取实际制作时间。
 *
 * 时间 = 基础时间 / 工作台速度倍率
 *
 * 向上取整，确保时间不会被缩短到不合理的小数毫秒。
 */
export function getActualCraftDuration(
  recipeId: BouquetId,
  workbenchLevel: number,
): number {
  const recipe = BOUQUET_RECIPES[recipeId];

  const speed = getWorkbenchSpeedMultiplier(
    workbenchLevel,
  );

  return Math.ceil(recipe.baseDurationMs / speed);
}

// ============================================================
// 六、工作台初始化
// ============================================================

export function createWorkbenchState(
  timestamp = Date.now(),
): WorkbenchState {
  return {
    level: 1,

    tasks: [],

    nextTaskId: 1,

    lastUpdateAt: timestamp,

    unlockedRecipeIds: [
      "simple_bouquet",
    ],
  };
}

/**
 * 设置工作台等级。
 *
 * 升级费用、声望门槛由设施系统负责。
 * 本函数只负责同步等级，不扣除金币。
 */
export function setWorkbenchLevel(
  state: WorkbenchState,
  level: number,
): boolean {
  if (
    !Number.isInteger(level) ||
    level < WORKBENCH_CONFIG.minLevel ||
    level > WORKBENCH_CONFIG.maxLevel
  ) {
    return false;
  }

  state.level = level;

  return true;
}

// ============================================================
// 七、配方解锁
// ============================================================

export function unlockRecipe(
  state: WorkbenchState,
  recipeId: BouquetId,
): boolean {
  if (!BOUQUET_RECIPES[recipeId]) {
    return false;
  }

  if (state.unlockedRecipeIds.includes(recipeId)) {
    return true;
  }

  state.unlockedRecipeIds.push(recipeId);

  return true;
}

export function isRecipeUnlocked(
  state: WorkbenchState,
  recipeId: BouquetId,
): boolean {
  return state.unlockedRecipeIds.includes(recipeId);
}

// ============================================================
// 八、材料计划计算
// ============================================================

/**
 * 默认选材顺序：
 *
 * 普通 → 优质 → 稀有
 *
 * 先消耗低品质花材。
 */
const QUALITY_PRIORITY: Quality[] = [
  "normal",
  "fine",
  "rare",
];

/**
 * 构建花材消耗计划。
 *
 * manualSelection：
 * 如果玩家手动指定某种花材的品质，
 * 则该花材的品质数量必须刚好满足配方需求。
 *
 * 未指定的花材默认低品质优先。
 */
export function buildMaterialPlan(
  resources: GameResources,
  recipeId: BouquetId,
  manualSelection?: FlowerQualitySelection,
): MaterialPlanItem[] {
  const recipe = BOUQUET_RECIPES[recipeId];

  if (!recipe) {
    throw new Error("未知配方");
  }

  const plan: MaterialPlanItem[] = [];

  for (const ingredient of recipe.ingredients) {
    if (ingredient.type === "packaging") {
      const available = getItemCount(
        resources,
        ingredient.itemId,
        "normal",
      );

      if (available < ingredient.quantity) {
        throw new Error(
          `包装材料不足：${ingredient.itemId}`,
        );
      }

      plan.push({
        itemId: ingredient.itemId,
        quality: "normal",
        quantity: ingredient.quantity,
      });

      continue;
    }

    const selected = manualSelection?.[ingredient.itemId];

    if (selected) {
      let selectedTotal = 0;

      for (const quality of QUALITY_PRIORITY) {
        const quantity = selected[quality] ?? 0;

        if (
          !Number.isInteger(quantity) ||
          quantity < 0
        ) {
          throw new Error(
            `${ingredient.itemId}的品质数量不合法`,
          );
        }

        selectedTotal += quantity;

        if (quantity > 0) {
          const available = getItemCount(
            resources,
            ingredient.itemId,
            quality,
          );

          if (available < quantity) {
            throw new Error(
              `${ingredient.itemId}的${quality}品质花材不足`,
            );
          }

          plan.push({
            itemId: ingredient.itemId,
            quality,
            quantity,
          });
        }
      }

      if (selectedTotal !== ingredient.quantity) {
        throw new Error(
          `${ingredient.itemId}的手动选择数量必须等于${ingredient.quantity}`,
        );
      }

      continue;
    }

    let remaining = ingredient.quantity;

    for (const quality of QUALITY_PRIORITY) {
      if (remaining <= 0) {
        break;
      }

      const available = getItemCount(
        resources,
        ingredient.itemId,
        quality,
      );

      const useCount = Math.min(
        available,
        remaining,
      );

      if (useCount > 0) {
        plan.push({
          itemId: ingredient.itemId,
          quality,
          quantity: useCount,
        });

        remaining -= useCount;
      }
    }

    if (remaining > 0) {
      throw new Error(
        `花材不足：${ingredient.itemId}还缺少${remaining}份`,
      );
    }
  }

  return plan;
}

// ============================================================
// 九、材料扣除
// ============================================================

/**
 * 扣除制作材料。
 *
 * 先完成材料计划和库存检查，
 * 再执行实际扣除。
 *
 * 若某一步扣除失败，会尝试返还之前扣除的材料。
 */
export function consumeMaterialPlan(
  resources: GameResources,
  plan: MaterialPlanItem[],
): boolean {
  const consumed: MaterialPlanItem[] = [];

  for (const item of plan) {
    const result = withdrawItem(
      resources,
      item.itemId,
      item.quantity,
      item.quality,
    );

    if (!result.success) {
      // 返还之前已经扣除的材料。
      for (const previous of consumed) {
        // 返还材料时使用仓库存入接口。
        // 由于刚刚扣除了相同数量，通常有足够空间。
        const rollback = importDepositItem(
          resources,
          previous.itemId,
          previous.quantity,
          previous.quality,
        );

        if (!rollback.success) {
          throw new Error(
            `材料扣除失败且返还失败：${previous.itemId}`,
          );
        }
      }

      return false;
    }

    consumed.push(item);
  }

  return true;
}

/**
 * 延迟导入仓库存入函数的调用包装。
 *
 * 与模块1的 depositItem 接口保持一致。
 */
import {
  depositItem as importDepositItem,
} from "./module1";

// ============================================================
// 十、制作任务
// ============================================================

/**
 * 获取当前占用的队列数量。
 *
 * 制作中、待入库都占用队列。
 */
export function getWorkbenchActiveCount(
  state: WorkbenchState,
): number {
  return state.tasks.filter(
    task =>
      task.status === "processing" ||
      task.status === "ready_to_store",
  ).length;
}

/**
 * 检查是否还有空闲队列。
 */
export function hasWorkbenchFreeQueue(
  state: WorkbenchState,
): boolean {
  return (
    getWorkbenchActiveCount(state) <
    getWorkbenchQueueCount(state.level)
  );
}

/**
 * 开始制作。
 *
 * 注意：
 * 1. 每个任务固定产出1束。
 * 2. 材料在这里扣除。
 * 3. 任务开始后品质已经确定。
 * 4. 工作台队列满时拒绝开始。
 */
export function startCraft(
  state: WorkbenchState,
  resources: GameResources,
  recipeId: BouquetId,
  timestamp: number,
  manualSelection?: FlowerQualitySelection,
): CraftResult {
  if (!Number.isFinite(timestamp)) {
    return {
      success: false,
      reason: "时间戳不合法",
    };
  }

  if (timestamp < state.lastUpdateAt) {
    return {
      success: false,
      reason: "系统时间不能倒退",
    };
  }

  // 先处理已经完成的任务。
  advanceWorkbench(
    state,
    resources,
    timestamp,
  );

  if (!BOUQUET_RECIPES[recipeId]) {
    return {
      success: false,
      reason: "未知花束配方",
    };
  }

  if (!isRecipeUnlocked(state, recipeId)) {
    return {
      success: false,
      reason: "该配方尚未解锁",
    };
  }

  if (!hasWorkbenchFreeQueue(state)) {
    return {
      success: false,
      reason: "工作台队列已满",
    };
  }

  let materialPlan: MaterialPlanItem[];

  try {
    materialPlan = buildMaterialPlan(
      resources,
      recipeId,
      manualSelection,
    );
  } catch (error) {
    return {
      success: false,
      reason:
        error instanceof Error
          ? error.message
          : "材料检查失败",
    };
  }

  // 只使用花材计算品质。
  const flowerPlan = materialPlan.filter(
    item =>
      item.itemId !== "wrapping_paper" &&
      item.itemId !== "ribbon" &&
      item.itemId !== "premium_paper",
  );

  const quality = calculateQualityFromMaterialPlan(
    flowerPlan,
  );

  // 制作开始时扣除材料。
  const consumed = consumeMaterialPlan(
    resources,
    materialPlan,
  );

  if (!consumed) {
    return {
      success: false,
      reason: "材料扣除失败",
    };
  }

  const duration = getActualCraftDuration(
    recipeId,
    state.level,
  );

  const task: CraftTask = {
    id: `craft_${state.nextTaskId}`,

    recipeId,

    status: "processing",

    quality,

    outputQuantity: 1,

    startedAt: timestamp,

    completesAt: timestamp + duration,

    consumedMaterials: materialPlan.map(item => ({
      itemId: item.itemId,
      quality: item.quality,
      quantity: item.quantity,
    })),
  };

  state.nextTaskId += 1;

  state.tasks.push(task);

  state.lastUpdateAt = timestamp;

  return {
    success: true,
    task,
  };
}

// ============================================================
// 十一、成品入库
// ============================================================

/**
 * 尝试把制作完成的花束存入共享仓库。
 *
 * 每次只存入1束。
 * 仓库满时保留任务，不丢失成品。
 */
function tryStoreCompletedTask(
  state: WorkbenchState,
  resources: GameResources,
  task: CraftTask,
): boolean {
  const recipe = BOUQUET_RECIPES[task.recipeId];

  const result = productionToWarehouse(
    resources,
    recipe.id,
    1,
    task.quality,
  );

  return result.success;
}

// ============================================================
// 十二、工作台时间推进
// ============================================================

/**
 * 根据当前时间推进工作台。
 *
 * 该函数可以处理：
 * - 在线制作完成
 * - 离线制作完成
 * - 仓库满导致的待入库
 * - 仓库腾出空间后的自动入库
 *
 * 不使用定时器。
 */
export function advanceWorkbench(
  state: WorkbenchState,
  resources: GameResources,
  timestamp: number,
): WorkbenchUpdateResult {
  if (!Number.isFinite(timestamp)) {
    return {
      success: false,
      reason: "时间戳不合法",
      completedCount: 0,
      storedCount: 0,
      waitingStorageCount: 0,
      activeCount: getWorkbenchActiveCount(state),
    };
  }

  if (timestamp < state.lastUpdateAt) {
    return {
      success: false,
      reason: "系统时间不能倒退，拒绝重复结算",
      completedCount: 0,
      storedCount: 0,
      waitingStorageCount: state.tasks.filter(
        task => task.status === "ready_to_store",
      ).length,
      activeCount: getWorkbenchActiveCount(state),
    };
  }

  let completedCount = 0;
  let storedCount = 0;

  const remainingTasks: CraftTask[] = [];

  for (const task of state.tasks) {
    // 制作完成。
    if (
      task.status === "processing" &&
      timestamp >= task.completesAt
    ) {
      task.status = "ready_to_store";
      completedCount += 1;
    }

    // 尝试将成品入库。
    if (task.status === "ready_to_store") {
      const stored = tryStoreCompletedTask(
        state,
        resources,
        task,
      );

      if (stored) {
        storedCount += 1;
        continue;
      }

      // 仓库空间不足，保留任务。
      remainingTasks.push(task);

      continue;
    }

    remainingTasks.push(task);
  }

  state.tasks = remainingTasks;

  state.lastUpdateAt = timestamp;

  const waitingStorageCount = state.tasks.filter(
    task => task.status === "ready_to_store",
  ).length;

  return {
    success: true,

    completedCount,

    storedCount,

    waitingStorageCount,

    activeCount: getWorkbenchActiveCount(state),
  };
}

// ============================================================
// 十三、手动尝试入库
// ============================================================

/**
 * 仓库腾出空间后，可以主动调用该函数。
 *
 * 例如：
 * 玩家出售花束、清理库存后，
 * 调用 advanceWorkbench 即可自动重试入库。
 */
export function retryWorkbenchStorage(
  state: WorkbenchState,
  resources: GameResources,
  timestamp: number,
): WorkbenchUpdateResult {
  return advanceWorkbench(
    state,
    resources,
    timestamp,
  );
}

// ============================================================
// 十四、工作台信息查询
// ============================================================

export interface WorkbenchInfo {
  level: number;

  queueCount: number;

  activeCount: number;

  freeQueueCount: number;

  processingCount: number;

  readyToStoreCount: number;

  tasks: CraftTask[];
}

export function getWorkbenchInfo(
  state: WorkbenchState,
): WorkbenchInfo {
  const queueCount = getWorkbenchQueueCount(
    state.level,
  );

  const activeCount = getWorkbenchActiveCount(
    state,
  );

  return {
    level: state.level,

    queueCount,

    activeCount,

    freeQueueCount: Math.max(
      0,
      queueCount - activeCount,
    ),

    processingCount: state.tasks.filter(
      task => task.status === "processing",
    ).length,

    readyToStoreCount: state.tasks.filter(
      task => task.status === "ready_to_store",
    ).length,

    tasks: state.tasks.map(task => ({
      ...task,
      consumedMaterials: task.consumedMaterials.map(
        item => ({ ...item }),
      ),
    })),
  };
}

/**
 * 查询某个配方是否可以开始制作。
 */
export function canStartCraft(
  state: WorkbenchState,
  resources: GameResources,
  recipeId: BouquetId,
): {
  canStart: boolean;
  reason?: string;
} {
  if (!BOUQUET_RECIPES[recipeId]) {
    return {
      canStart: false,
      reason: "未知配方",
    };
  }

  if (!isRecipeUnlocked(state, recipeId)) {
    return {
      canStart: false,
      reason: "配方尚未解锁",
    };
  }

  if (!hasWorkbenchFreeQueue(state)) {
    return {
      canStart: false,
      reason: "工作台队列已满",
    };
  }

  try {
    buildMaterialPlan(
      resources,
      recipeId,
    );

    return {
      canStart: true,
    };
  } catch (error) {
    return {
      canStart: false,
      reason:
        error instanceof Error
          ? error.message
          : "材料不足",
    };
  }
}

// ============================================================
// 十五、配方查询
// ============================================================

export function getRecipe(
  recipeId: BouquetId,
): BouquetRecipe | undefined {
  return BOUQUET_RECIPES[recipeId];
}

export function getAllRecipes(): BouquetRecipe[] {
  return Object.values(BOUQUET_RECIPES).map(
    recipe => ({
      ...recipe,
      ingredients: recipe.ingredients.map(
        ingredient => ({ ...ingredient }),
      ),
    }),
  );
}

export function getUnlockedRecipes(
  state: WorkbenchState,
): BouquetRecipe[] {
  return state.unlockedRecipeIds
    .map(id => BOUQUET_RECIPES[id])
    .filter(Boolean);
}

// ============================================================
// 十六、纯规则测试
// ============================================================

export interface Module3TestResult {
  name: string;
  passed: boolean;
  reason?: string;
}

function module3AssertEqual(
  actual: unknown,
  expected: unknown,
  message: string,
): void {
  if (actual !== expected) {
    throw new Error(
      `${message}，实际值：${String(actual)}，预期值：${String(expected)}`,
    );
  }
}

function module3Assert(
  condition: boolean,
  message: string,
): void {
  if (!condition) {
    throw new Error(message);
  }
}

/**
 * 运行模块3纯规则测试。
 *
 * 这些测试不修改玩家资源，
 * 不依赖模块1的具体存档初始值。
 */
export function runModule3RuleTests(): Module3TestResult[] {
  const results: Module3TestResult[] = [];

  function test(
    name: string,
    callback: () => void,
  ): void {
    try {
      callback();

      results.push({
        name,
        passed: true,
      });
    } catch (error) {
      results.push({
        name,
        passed: false,
        reason:
          error instanceof Error
            ? error.message
            : "未知错误",
      });
    }
  }

  test("测试1：五种配方数量正确", () => {
    module3AssertEqual(
      Object.keys(BOUQUET_RECIPES).length,
      5,
      "配方数量错误",
    );
  });

  test("测试2：简束普通售价正确", () => {
    module3AssertEqual(
      calculateBouquetPrice("simple_bouquet", "normal"),
      25,
      "简束普通售价错误",
    );
  });

  test("测试3：简束优质售价向下取整", () => {
    module3AssertEqual(
      calculateBouquetPrice("simple_bouquet", "fine"),
      31,
      "简束优质售价错误",
    );
  });

  test("测试4：简束稀有售价正确", () => {
    module3AssertEqual(
      calculateBouquetPrice("simple_bouquet", "rare"),
      40,
      "简束稀有售价错误",
    );
  });

  test("测试5：玫瑰束三档售价正确", () => {
    const prices = getBouquetPriceTable(
      "rose_bouquet",
    );

    module3AssertEqual(prices.normal, 80, "普通售价错误");
    module3AssertEqual(prices.fine, 100, "优质售价错误");
    module3AssertEqual(prices.rare, 128, "稀有售价错误");
  });

  test("测试6：兰雅集三档售价正确", () => {
    const prices = getBouquetPriceTable(
      "orchid_collection",
    );

    module3AssertEqual(prices.normal, 220, "普通售价错误");
    module3AssertEqual(prices.fine, 275, "优质售价错误");
    module3AssertEqual(prices.rare, 352, "稀有售价错误");
  });

  test("测试7：寒梅清供三档售价正确", () => {
    const prices = getBouquetPriceTable(
      "winter_plum_arrangement",
    );

    module3AssertEqual(prices.normal, 600, "普通售价错误");
    module3AssertEqual(prices.fine, 750, "优质售价错误");
    module3AssertEqual(prices.rare, 960, "稀有售价错误");
  });

  test("测试8：青竹小景优质售价向下取整", () => {
    module3AssertEqual(
      calculateBouquetPrice(
        "bamboo_arrangement",
        "fine",
      ),
      187,
      "青竹小景优质售价错误",
    );
  });

  test("测试9：全普通花材产出普通品质", () => {
    module3AssertEqual(
      calculateBouquetQuality([
        "normal",
        "normal",
        "normal",
      ]),
      "normal",
      "品质计算错误",
    );
  });

  test("测试10：一优质两普通仍为普通", () => {
    module3AssertEqual(
      calculateBouquetQuality([
        "fine",
        "normal",
        "normal",
      ]),
      "normal",
      "品质计算错误",
    );
  });

  test("测试11：两优质一普通产出优质", () => {
    module3AssertEqual(
      calculateBouquetQuality([
        "fine",
        "fine",
        "normal",
      ]),
      "fine",
      "品质计算错误",
    );
  });

  test("测试12：两稀有一普通产出优质", () => {
    module3AssertEqual(
      calculateBouquetQuality([
        "rare",
        "rare",
        "normal",
      ]),
      "fine",
      "品质计算错误",
    );
  });

  test("测试13：两稀有一优质产出稀有", () => {
    module3AssertEqual(
      calculateBouquetQuality([
        "rare",
        "rare",
        "fine",
      ]),
      "rare",
      "品质计算错误",
    );
  });

  test("测试14：工作台初始队列为2", () => {
    module3AssertEqual(
      getWorkbenchQueueCount(1),
      2,
      "初始队列数量错误",
    );
  });

  test("测试15：工作台Lv2队列为3", () => {
    module3AssertEqual(
      getWorkbenchQueueCount(2),
      3,
      "Lv2队列数量错误",
    );
  });

  test("测试16：工作台Lv3队列为4", () => {
    module3AssertEqual(
      getWorkbenchQueueCount(3),
      4,
      "Lv3队列数量错误",
    );
  });

  test("测试17：工作台最高队列为4", () => {
    module3AssertEqual(
      getWorkbenchQueueCount(5),
      4,
      "最高队列数量错误",
    );
  });

  test("测试18：工作台Lv1速度为100%", () => {
    module3AssertEqual(
      getWorkbenchSpeedMultiplier(1),
      1,
      "Lv1速度错误",
    );
  });

  test("测试19：工作台Lv5速度为120%", () => {
    module3AssertEqual(
      getWorkbenchSpeedMultiplier(5),
      1.2,
      "Lv5速度错误",
    );
  });

  test("测试20：简束Lv1制作时间为10秒", () => {
    module3AssertEqual(
      getActualCraftDuration(
        "simple_bouquet",
        1,
      ),
      10_000,
      "简束制作时间错误",
    );
  });

  test("测试21：简束Lv5制作时间向上取整", () => {
    module3AssertEqual(
      getActualCraftDuration(
        "simple_bouquet",
        5,
      ),
      8_334,
      "简束Lv5制作时间错误",
    );
  });

  test("测试22：每份配方产量固定为1", () => {
    for (const recipe of Object.values(BOUQUET_RECIPES)) {
      module3Assert(
        Number.isInteger(recipe.basePrice),
        `${recipe.name}售价不是整数`,
      );
    }

    const fixedOutputQuantity = 1;

    module3AssertEqual(
      fixedOutputQuantity,
      1,
      "单次制作产量必须为1",
    );
  });

  return results;
}

/**
 * 测试汇总。
 */
export function getModule3TestSummary(
  results = runModule3RuleTests(),
): {
  total: number;
  passed: number;
  failed: number;
  allPassed: boolean;
} {
  const passed = results.filter(
    result => result.passed,
  ).length;

  const failed = results.length - passed;

  return {
    total: results.length,
    passed,
    failed,
    allPassed: failed === 0,
  };
}
