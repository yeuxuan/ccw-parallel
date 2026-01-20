/**
 * 文件锁工具（多进程安全）
 */

import lockfile from 'proper-lockfile';
import fs from 'fs/promises';
import path from 'path';
import { logger } from '../utils/logger.js';

export interface LockOptions {
  stale?: number;      // 锁过期时间（毫秒）
  retries?: number;    // 重试次数
  retryWait?: number;  // 重试间隔（毫秒）
}

const DEFAULT_OPTIONS: LockOptions = {
  stale: 10000,        // 10秒
  retries: 5,
  retryWait: 200,
};

/**
 * 确保文件存在
 */
async function ensureFile(filePath: string): Promise<void> {
  try {
    await fs.access(filePath);
  } catch {
    const dir = path.dirname(filePath);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(filePath, '{}');
  }
}

/**
 * 获取文件锁
 */
export async function acquireLock(
  filePath: string,
  options: LockOptions = {}
): Promise<() => Promise<void>> {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  await ensureFile(filePath);

  let retries = opts.retries || 5;
  let lastError: Error | null = null;

  while (retries > 0) {
    try {
      const release = await lockfile.lock(filePath, {
        stale: opts.stale,
        retries: 0,
      });

      logger.debug(`Lock acquired: ${filePath}`);

      return async () => {
        try {
          await release();
          logger.debug(`Lock released: ${filePath}`);
        } catch (err) {
          logger.warn(`Failed to release lock: ${filePath}`, err);
        }
      };
    } catch (err) {
      lastError = err as Error;
      retries--;
      if (retries > 0) {
        await new Promise((resolve) => setTimeout(resolve, opts.retryWait));
      }
    }
  }

  throw new Error(`Failed to acquire lock on ${filePath}: ${lastError?.message}`);
}

/**
 * 检查文件是否被锁定
 */
export async function isLocked(filePath: string): Promise<boolean> {
  try {
    await ensureFile(filePath);
    return await lockfile.check(filePath);
  } catch {
    return false;
  }
}

/**
 * 带锁执行操作
 */
export async function withLock<T>(
  filePath: string,
  operation: () => Promise<T>,
  options: LockOptions = {}
): Promise<T> {
  const release = await acquireLock(filePath, options);
  try {
    return await operation();
  } finally {
    await release();
  }
}
