import * as fs from 'fs-extra';
import * as path from 'path';
import chalk from 'chalk';

/**
 * InteractivePrompt - Interactive file and directory selection utilities
 */
export class InteractivePrompt {
  /**
   * List files in a directory with optional extension filter
   */
  async listFiles(
    dirPath: string,
    extensions?: string[]
  ): Promise<string[]> {
    const absolutePath = path.resolve(dirPath);

    if (!(await fs.pathExists(absolutePath))) {
      throw new Error(`Directory not found: ${absolutePath}`);
    }

    const stats = await fs.stat(absolutePath);
    if (!stats.isDirectory()) {
      throw new Error(`Not a directory: ${absolutePath}`);
    }

    const entries = await fs.readdir(absolutePath, { withFileTypes: true });
    let files = entries
      .filter(entry => entry.isFile())
      .map(entry => entry.name);

    if (extensions && extensions.length > 0) {
      files = files.filter(file => {
        const ext = path.extname(file).toLowerCase();
        return extensions.includes(ext);
      });
    }

    return files;
  }

  /**
   * List files recursively in a directory
   */
  async listFilesRecursive(
    dirPath: string,
    extensions?: string[]
  ): Promise<string[]> {
    const absolutePath = path.resolve(dirPath);
    const results: string[] = [];

    if (!(await fs.pathExists(absolutePath))) {
      throw new Error(`Directory not found: ${absolutePath}`);
    }

    const entries = await fs.readdir(absolutePath, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(absolutePath, entry.name);
      if (entry.isDirectory()) {
        const subFiles = await this.listFilesRecursive(fullPath, extensions);
        results.push(...subFiles);
      } else if (entry.isFile()) {
        if (!extensions || extensions.length === 0) {
          results.push(fullPath);
        } else {
          const ext = path.extname(entry.name).toLowerCase();
          if (extensions.includes(ext)) {
            results.push(fullPath);
          }
        }
      }
    }

    return results;
  }

  /**
   * Select files interactively from a list
   */
  selectFilesFromList(
    files: string[],
    options?: {
      multiple?: boolean;
      defaultSelected?: number[];
    }
  ): { selected: string[]; cancelled: boolean } {
    if (files.length === 0) {
      return { selected: [], cancelled: true };
    }

    // For simplicity in non-interactive environments, return all files
    // Interactive selection would require readline
    const multiple = options?.multiple ?? false;
    const defaultSelected = options?.defaultSelected ?? [];

    if (multiple) {
      return { selected: files, cancelled: false };
    }

    return { selected: [files[0]], cancelled: false };
  }

  /**
   * Find files matching glob patterns
   */
  async findFilesByPattern(
    baseDir: string,
    pattern: string
  ): Promise<string[]> {
    const absoluteBase = path.resolve(baseDir);
    const allFiles = await this.listFilesRecursive(absoluteBase);

    // Simple glob matching for **/*.xlsx style patterns
    if (pattern.includes('*')) {
      const normalizedPattern = pattern.replace(/\*\*/g, '**');
      const regexPattern = this.globToRegex(normalizedPattern);
      const regex = new RegExp(regexPattern);

      return allFiles.filter(file => {
        const relativePath = path.relative(absoluteBase, file);
        return regex.test(relativePath) || regex.test(file);
      });
    }

    // Direct file path
    const fullPath = path.join(absoluteBase, pattern);
    if (await fs.pathExists(fullPath)) {
      const stats = await fs.stat(fullPath);
      if (stats.isFile()) {
        return [fullPath];
      }
    }

    return [];
  }

  /**
   * Convert glob pattern to regex
   */
  private globToRegex(glob: string): string {
    let regex = glob
      .replace(/\./g, '\\.')
      .replace(/\*\*/g, '.*')
      .replace(/\*/g, '[^/\\\\]*')
      .replace(/\?/g, '.');

    return regex;
  }

  /**
   * Format file size for display
   */
  formatFileSize(bytes: number): string {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  }

  /**
   * Display files with selection numbers
   */
  displayFileList(
    files: string[],
    options?: {
      showPath?: boolean;
      showSize?: boolean;
      maxDisplay?: number;
    }
  ): void {
    const showPath = options?.showPath ?? false;
    const showSize = options?.showSize ?? false;
    const maxDisplay = options?.maxDisplay ?? 50;

    console.log(chalk.bold('\n发现以下文件:'));

    const displayFiles = files.slice(0, maxDisplay);

    for (let i = 0; i < displayFiles.length; i++) {
      const file = displayFiles[i];
      const relativePath = path.relative(process.cwd(), file);
      let displayName = showPath ? relativePath : path.basename(file);

      if (showSize) {
        // Size display would need async file stat
        displayName = `${displayName}`;
      }

      console.log(`  ${chalk.cyan(String(i + 1).padStart(3, ' '))}. ${displayName}`);
    }

    if (files.length > maxDisplay) {
      console.log(chalk.gray(`  ... 还有 ${files.length - maxDisplay} 个文件`));
    }

    console.log();
  }
}

export default InteractivePrompt;
