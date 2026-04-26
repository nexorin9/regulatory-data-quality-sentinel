import * as fs from 'fs-extra';
import * as path from 'path';
import { DataTable, CsvOptions, ExcelOptions, JsonOptions } from '../types';
import { CsvLoader } from './CsvLoader';
import { ExcelLoader } from './ExcelLoader';
import { JsonLoader } from './JsonLoader';

/**
 * Supported loader types
 */
export type LoaderType = 'csv' | 'excel' | 'json';

/**
 * Data loader interface for unified access
 */
export interface DataLoader {
  /**
   * Load data from a file
   * @param filePath - Path to the file
   * @param options - Optional loader-specific options
   * @returns DataTable or DataTable[] (Excel can return multiple sheets)
   */
  load(filePath: string, options?: CsvOptions | ExcelOptions | JsonOptions): Promise<DataTable | DataTable[]>;
}

/**
 * Supported file extensions mapped to loader types
 */
const EXTENSION_TO_LOADER: Record<string, LoaderType> = {
  '.csv': 'csv',
  '.xlsx': 'excel',
  '.xls': 'excel',
  '.json': 'json',
};

/**
 * Magic byte signatures for file type detection
 */
const FILE_SIGNATURES: Record<LoaderType, { bytes: number[]; offset?: number }> = {
  csv: { bytes: [] }, // CSV has no magic bytes, detected by extension
  excel: {
    bytes: [0x50, 0x4B, 0x03, 0x04], // ZIP-based (xlsx) starts with PK
    offset: 0,
  },
  json: { bytes: [0x7B] }, // JSON starts with '{'
};

/**
 * Progress callback type for concurrent loading
 */
export type LoadProgressCallback = (loaded: number, total: number, fileName: string) => void;

/**
 * DataLoaderFactory - Creates appropriate loaders based on file type
 * Provides unified interface for loading data from CSV, Excel, and JSON files
 */
export class DataLoaderFactory {
  private csvLoader: CsvLoader;
  private excelLoader: ExcelLoader;
  private jsonLoader: JsonLoader;

  constructor() {
    this.csvLoader = new CsvLoader();
    this.excelLoader = new ExcelLoader();
    this.jsonLoader = new JsonLoader();
  }

  /**
   * Detect file type by extension and magic bytes
   */
  async detectFileType(filePath: string): Promise<LoaderType> {
    const ext = path.extname(filePath).toLowerCase();

    // First try by extension
    if (EXTENSION_TO_LOADER[ext]) {
      const loaderType = EXTENSION_TO_LOADER[ext];

      // For CSV and JSON, extension is sufficient
      if (loaderType === 'csv' || loaderType === 'json') {
        return loaderType;
      }

      // For Excel, verify with magic bytes (xlsx is ZIP-based)
      if (loaderType === 'excel') {
        const isValid = await this.verifyExcelSignature(filePath);
        if (isValid) {
          return 'excel';
        }
      }
    }

    // Try to detect by reading magic bytes
    const detectedType = await this.detectByMagicBytes(filePath);
    if (detectedType) {
      return detectedType;
    }

    throw new Error(`Unsupported file type or unable to detect file type: ${filePath}`);
  }

  /**
   * Verify Excel file signature (PK zip header)
   */
  private async verifyExcelSignature(filePath: string): Promise<boolean> {
    try {
      const buffer = await fs.readFile(filePath);
      const signature = FILE_SIGNATURES.excel;

      if (buffer.length < 4) {
        return false;
      }

      for (let i = 0; i < signature.bytes.length; i++) {
        if (buffer[i] !== signature.bytes[i]) {
          return false;
        }
      }

      return true;
    } catch {
      return false;
    }
  }

  /**
   * Detect file type by reading magic bytes
   */
  private async detectByMagicBytes(filePath: string): Promise<LoaderType | null> {
    try {
      const buffer = await fs.readFile(filePath);

      if (buffer.length === 0) {
        return null;
      }

      // Check JSON: starts with '{' or '['
      if (buffer[0] === 0x7B || buffer[0] === 0x5B) { // '{' or '['
        return 'json';
      }

      // Check Excel (xlsx): ZIP signature PK (50 4B 03 04)
      if (buffer[0] === 0x50 && buffer[1] === 0x4B && buffer[2] === 0x03 && buffer[3] === 0x04) {
        return 'excel';
      }

      // Default to CSV if it looks like text
      if (buffer[0] >= 0x20 && buffer[0] < 0x7F) {
        return 'csv';
      }

      return null;
    } catch {
      return null;
    }
  }

  /**
   * Create appropriate loader for a file
   * @param filePath - Path to the file
   * @returns Loader instance
   */
  createLoader(filePath: string): DataLoader {
    const ext = path.extname(filePath).toLowerCase();
    const loaderType = EXTENSION_TO_LOADER[ext];

    switch (loaderType) {
      case 'csv':
        return this.csvLoader;
      case 'excel':
        return this.excelLoader;
      case 'json':
        return this.jsonLoader;
      default:
        throw new Error(`Unsupported file type: ${ext}`);
    }
  }

  /**
   * Load a single file and return DataTable(s)
   * @param filePath - Path to the file
   * @param options - Optional loader-specific options
   * @returns DataTable or DataTable[] (Excel can return multiple sheets)
   */
  async load(filePath: string, options?: CsvOptions | ExcelOptions | JsonOptions): Promise<DataTable | DataTable[]> {
    const absolutePath = path.resolve(filePath);

    if (!(await fs.pathExists(absolutePath))) {
      throw new Error(`File not found: ${absolutePath}`);
    }

    const stats = await fs.stat(absolutePath);
    if (!stats.isFile()) {
      throw new Error(`Not a file: ${absolutePath}`);
    }

    const loader = this.createLoader(filePath);
    return loader.load(absolutePath, options);
  }

  /**
   * Load a single file and always return DataTable[] (flattening Excel sheets)
   * @param filePath - Path to the file
   * @param options - Optional loader-specific options
   * @returns DataTable[] (always array, even for single-sheet files)
   */
  async loadAsArray(filePath: string, options?: CsvOptions | ExcelOptions | JsonOptions): Promise<DataTable[]> {
    const result = await this.load(filePath, options);

    if (Array.isArray(result)) {
      return result;
    }

    return [result];
  }

  /**
   * Load multiple files and return a map of file path to DataTable(s)
   * @param filePaths - Array of file paths
   * @param options - Optional loader-specific options
   * @returns Map of file path to DataTable or DataTable[]
   */
  async loadMultiple(filePaths: string[]): Promise<Map<string, DataTable | DataTable[]>> {
    const results = new Map<string, DataTable | DataTable[]>();
    const errors: string[] = [];

    for (const filePath of filePaths) {
      try {
        const result = await this.load(filePath);
        results.set(filePath, result);
      } catch (e) {
        const error = e as Error;
        errors.push(`${filePath}: ${error.message}`);
      }
    }

    if (errors.length > 0 && errors.length === filePaths.length) {
      throw new Error(`Failed to load all files:\n${errors.join('\n')}`);
    }

    return results;
  }

  /**
   * Load multiple files and always return DataTable[] (flattening Excel sheets)
   * @param filePaths - Array of file paths
   * @param options - Optional loader-specific options
   * @returns Map of file path to DataTable[]
   */
  async loadMultipleAsArray(filePaths: string[]): Promise<Map<string, DataTable[]>> {
    const results = new Map<string, DataTable[]>();
    const errors: string[] = [];

    for (const filePath of filePaths) {
      try {
        const result = await this.loadAsArray(filePath);
        results.set(filePath, result);
      } catch (e) {
        const error = e as Error;
        errors.push(`${filePath}: ${error.message}`);
      }
    }

    if (errors.length > 0 && errors.length === filePaths.length) {
      throw new Error(`Failed to load all files:\n${errors.join('\n')}`);
    }

    return results;
  }

  /**
   * Load multiple files concurrently with progress tracking
   * @param filePaths - Array of file paths
   * @param options - Optional loader-specific options
   * @param onProgress - Progress callback (loaded, total, currentFileName)
   * @param concurrency - Maximum concurrent loads (default: 10)
   * @returns Map of file path to DataTable[]
   */
  async loadMultipleConcurrent(
    filePaths: string[],
    options?: CsvOptions | ExcelOptions | JsonOptions,
    onProgress?: LoadProgressCallback,
    concurrency: number = 10
  ): Promise<Map<string, DataTable[]>> {
    const results = new Map<string, DataTable[]>();
    const errors: Array<{ file: string; error: string }> = [];
    const total = filePaths.length;
    let loaded = 0;

    // Process files in batches to limit concurrency
    for (let i = 0; i < filePaths.length; i += concurrency) {
      const batch = filePaths.slice(i, i + concurrency);

      const batchPromises = batch.map(async (filePath: string) => {
        try {
          const result = await this.loadAsArray(filePath);
          results.set(filePath, result);

          loaded++;
          if (onProgress) {
            onProgress(loaded, total, path.basename(filePath));
          }

          return { success: true as const, filePath, result };
        } catch (e) {
          const error = e as Error;

          loaded++;
          if (onProgress) {
            onProgress(loaded, total, path.basename(filePath));
          }

          return { success: false as const, filePath, error: error.message };
        }
      });

      const batchResults = await Promise.all(batchPromises);

      // Collect errors
      for (const res of batchResults) {
        if (!res.success) {
          errors.push({ file: res.filePath as string, error: res.error as string });
        }
      }
    }

    // Log errors if some files failed but not all
    if (errors.length > 0 && errors.length < total) {
      console.warn(`Warning: ${errors.length} file(s) failed to load:`);
      for (const err of errors) {
        console.warn(`  - ${path.basename(err.file)}: ${err.error}`);
      }
    }

    // Throw only if ALL files failed
    if (errors.length > 0 && errors.length === total) {
      throw new Error(`Failed to load all ${total} files:\n${errors.map(e => `${e.file}: ${e.error}`).join('\n')}`);
    }

    return results;
  }

  /**
   * Get list of supported file extensions
   */
  getSupportedExtensions(): string[] {
    return Object.keys(EXTENSION_TO_LOADER);
  }

  /**
   * Check if a file extension is supported
   */
  isSupported(filePath: string): boolean {
    const ext = path.extname(filePath).toLowerCase();
    return ext in EXTENSION_TO_LOADER;
  }
}

export default DataLoaderFactory;