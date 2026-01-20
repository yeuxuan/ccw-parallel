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
 * 将中文标题转换为拼音或简写
 * 简单实现：提取英文单词，过滤中文
 */
function extractEnglishWords(text: string): string {
  // 提取英文单词和数字
  const englishWords = text.match(/[a-zA-Z0-9]+/g);
  if (englishWords && englishWords.length > 0) {
    return englishWords.join('-').toLowerCase();
  }
  return '';
}

/**
 * 常见中文关键词到英文的映射
 */
const CHINESE_TO_ENGLISH: Record<string, string> = {
  '登录': 'login',
  '注册': 'register',
  '用户': 'user',
  '认证': 'auth',
  '授权': 'auth',
  '支付': 'payment',
  '订单': 'order',
  '商品': 'product',
  '购物车': 'cart',
  '搜索': 'search',
  '配置': 'config',
  '设置': 'settings',
  '日志': 'log',
  '缓存': 'cache',
  '数据库': 'db',
  '接口': 'api',
  '服务': 'service',
  '组件': 'component',
  '模块': 'module',
  '测试': 'test',
  '文档': 'docs',
  '修复': 'fix',
  '优化': 'optimize',
  '重构': 'refactor',
  '添加': 'add',
  '删除': 'remove',
  '更新': 'update',
  '实现': 'impl',
  '功能': 'feature',
  '错误': 'error',
  '处理': 'handle',
  '验证': 'validate',
  '导出': 'export',
  '导入': 'import',
  '上传': 'upload',
  '下载': 'download',
  '列表': 'list',
  '详情': 'detail',
  '表单': 'form',
  '页面': 'page',
  '路由': 'route',
  '状态': 'state',
  '管理': 'manage',
  '权限': 'permission',
  '角色': 'role',
  '通知': 'notify',
  '消息': 'message',
  '评论': 'comment',
  '分享': 'share',
  '收藏': 'favorite',
  '点赞': 'like',
  '关注': 'follow',
  '微信': 'wechat',
  '邮箱': 'email',
  '手机': 'mobile',
  '密码': 'password',
  '图片': 'image',
  '视频': 'video',
  '文件': 'file',
};

/**
 * 将中文标题转换为英文关键词
 */
function translateChineseKeywords(text: string): string {
  let result = text;

  // 替换常见中文关键词
  for (const [chinese, english] of Object.entries(CHINESE_TO_ENGLISH)) {
    result = result.replace(new RegExp(chinese, 'g'), ` ${english} `);
  }

  // 提取所有英文单词
  const words = result.match(/[a-zA-Z0-9]+/g);
  if (words && words.length > 0) {
    return words.slice(0, 4).join('-').toLowerCase(); // 最多取4个单词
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
