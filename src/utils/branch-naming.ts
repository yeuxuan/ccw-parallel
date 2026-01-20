/**
 * 分支命名工具
 * 根据任务内容生成符合 Git 规范的分支名称
 */

import type { TaskType } from '../types/task.js';

/**
 * 任务类型到分支前缀的映射
 */
const TYPE_PREFIX_MAP: Record<TaskType, string> = {
  feature: 'feature',
  bugfix: 'fix',
  refactor: 'refactor',
  test: 'test',
  docs: 'docs',
};

/**
 * 从标题中提取英文单词
 * 过滤通用词，只保留有意义的功能词
 */
function extractEnglishWords(text: string): string {
  // 提取英文单词和数字
  const englishWords = text.match(/[a-zA-Z0-9]+/g);
  if (englishWords && englishWords.length > 0) {
    // 过滤通用词
    const filtered = englishWords.filter(w => !IGNORE_WORDS.has(w.toLowerCase()));
    if (filtered.length > 0) {
      return filtered.join('-').toLowerCase();
    }
  }
  return '';
}

/**
 * 功能名词：中文到英文的映射（用于生成有意义的 slug）
 */
const FEATURE_NOUNS: Record<string, string> = {
  // 用户相关
  '登录': 'login',
  '注册': 'register',
  '用户': 'user',
  '认证': 'auth',
  '授权': 'auth',
  '权限': 'permission',
  '角色': 'role',
  '密码': 'password',

  // 业务功能
  '支付': 'payment',
  '订单': 'order',
  '商品': 'product',
  '购物车': 'cart',
  '搜索': 'search',
  '收藏': 'favorite',
  '点赞': 'like',
  '关注': 'follow',
  '评论': 'comment',
  '分享': 'share',
  '通知': 'notify',
  '消息': 'message',

  // 数据相关
  '列表': 'list',
  '详情': 'detail',
  '表单': 'form',
  '导出': 'export',
  '导入': 'import',
  '上传': 'upload',
  '下载': 'download',

  // 技术组件
  '配置': 'config',
  '设置': 'settings',
  '日志': 'log',
  '缓存': 'cache',
  '数据库': 'db',
  '接口': 'api',
  '服务': 'service',
  '组件': 'component',
  '模块': 'module',
  '页面': 'page',
  '路由': 'route',
  '状态': 'state',

  // 第三方
  '微信': 'wechat',
  '邮箱': 'email',
  '手机': 'mobile',

  // 媒体
  '图片': 'image',
  '视频': 'video',
  '文件': 'file',

  // 时间相关
  '明日': 'tomorrow',
  '今日': 'today',
  '预报': 'forecast',
  '天气': 'weather',
  '日期': 'date',
  '时间': 'time',

  // 国际化
  '中文': 'chinese',
  '英文': 'english',
  '语言': 'language',
  '切换': 'switch',
  '翻译': 'translate',
};

/**
 * 通用动词/形容词：这些词会被忽略，不会出现在 slug 中
 * 因为它们不能描述具体功能
 */
const IGNORE_WORDS = new Set([
  // 通用动词
  '实现', '添加', '删除', '更新', '修改', '创建', '修复',
  '优化', '重构', '处理', '完成', '开发', '编写', '调整',
  // 通用名词
  '功能', '特性', '模式', '方式', '方法', '逻辑', '代码',
  '系统', '项目', '任务', '工作', '核心', '基础', '简单',
  // 通用形容词
  '新', '旧', '好', '更多', '更好', '完整', '基本',
  // 英文通用词
  'add', 'remove', 'update', 'fix', 'impl', 'implement',
  'feature', 'function', 'method', 'code', 'task', 'work',
  'new', 'old', 'more', 'better', 'simple', 'basic', 'core',
]);

/**
 * 将中文标题转换为英文关键词
 * 只保留功能相关的名词，过滤通用动词
 */
function translateChineseKeywords(text: string): string {
  let result = text;

  // 先移除中文忽略词
  for (const word of IGNORE_WORDS) {
    if (/[\u4e00-\u9fa5]/.test(word)) {  // 只处理中文忽略词
      result = result.replace(new RegExp(word, 'g'), ' ');
    }
  }

  // 替换功能名词为英文
  for (const [chinese, english] of Object.entries(FEATURE_NOUNS)) {
    result = result.replace(new RegExp(chinese, 'g'), ` ${english} `);
  }

  // 提取所有英文单词
  const words = result.match(/[a-zA-Z0-9]+/g);
  if (words && words.length > 0) {
    // 过滤英文忽略词
    const filtered = words.filter(w => !IGNORE_WORDS.has(w.toLowerCase()));
    if (filtered.length > 0) {
      return filtered.slice(0, 4).join('-').toLowerCase(); // 最多取4个单词
    }
  }

  return '';
}

/**
 * 清理分支名称，确保符合 Git 规范
 * - 只允许字母、数字、连字符、下划线、斜杠
 * - 不能以连字符开头或结尾
 * - 不能有连续的连字符
 * - 转换为小写
 */
function sanitizeBranchName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\-_/]/g, '-')  // 替换非法字符为连字符
    .replace(/-+/g, '-')              // 合并连续连字符
    .replace(/^-+|-+$/g, '')          // 去除首尾连字符
    .slice(0, 50);                    // 限制长度
}

export interface BranchNameOptions {
  taskId: string;
  title: string;
  type?: TaskType;
  prefix?: string;  // 自定义前缀，如 'parallel'
}

/**
 * 生成分支名称
 * 格式: {prefix}/{type}/{slug}-{taskId}
 * 示例: parallel/feature/user-login-IMPL-1
 */
export function generateBranchName(options: BranchNameOptions): string {
  const { taskId, title, type = 'feature', prefix = 'parallel' } = options;

  // 获取类型前缀
  const typePrefix = TYPE_PREFIX_MAP[type] || 'feature';

  // 从标题生成 slug
  let slug = extractEnglishWords(title);
  if (!slug) {
    slug = translateChineseKeywords(title);
  }
  if (!slug) {
    slug = 'task';
  }

  // 清理并限制 slug 长度
  slug = sanitizeBranchName(slug).slice(0, 30);

  // 组合分支名称
  const branchName = `${prefix}/${typePrefix}/${slug}-${taskId}`;

  return sanitizeBranchName(branchName);
}

/**
 * 生成 worktree 目录名称
 * 格式: {type}-{slug}-{taskId}
 * 示例: feature-user-login-IMPL-1
 */
export function generateWorktreeDirName(options: BranchNameOptions): string {
  const { taskId, title, type = 'feature' } = options;

  // 获取类型前缀
  const typePrefix = TYPE_PREFIX_MAP[type] || 'feature';

  // 从标题生成 slug
  let slug = extractEnglishWords(title);
  if (!slug) {
    slug = translateChineseKeywords(title);
  }
  if (!slug) {
    slug = 'task';
  }

  // 清理并限制 slug 长度
  slug = sanitizeBranchName(slug).slice(0, 20);

  // 组合目录名称
  const dirName = `${typePrefix}-${slug}-${taskId}`;

  return sanitizeBranchName(dirName);
}

/**
 * 检查分支名称是否是 parallel 工具创建的
 */
export function isParallelBranch(branchName: string): boolean {
  return branchName.startsWith('parallel/') || branchName.startsWith('WT-');
}
