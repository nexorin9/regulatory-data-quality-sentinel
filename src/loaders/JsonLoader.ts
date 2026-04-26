import * as fs from 'fs-extra';
import * as path from 'path';
import { JsonOptions, DataTable } from '../types';

/**
 * JSON Loader - parses JSON files with support for nested structures and array expansion
 */
export class JsonLoader {
  /**
   * Load a JSON file and return a DataTable
   */
  async load(filePath: string, options?: JsonOptions): Promise<DataTable> {
    const absolutePath = path.resolve(filePath);

    if (!(await fs.pathExists(absolutePath))) {
      throw new Error(`JSON file not found: ${absolutePath}`);
    }

    const stats = await fs.stat(absolutePath);
    if (!stats.isFile()) {
      throw new Error(`Not a file: ${absolutePath}`);
    }

    const content = await fs.readFile(absolutePath, 'utf-8');
    let parsed: unknown;

    try {
      parsed = JSON.parse(content);
    } catch (e) {
      throw new Error(`Invalid JSON file: ${absolutePath}`);
    }

    const flatten = options?.flatten ?? true;
    const dataPath = options?.dataPath || '';
    const columnNames = options?.columnNames;

    // Navigate to the data array if dataPath is specified
    let data: unknown = parsed;
    if (dataPath) {
      data = this.getValueByJsonPath(parsed, dataPath);
    }

    // Normalize to array format
    const records = this.normalizeToArray(data);

    if (records.length === 0) {
      throw new Error(`JSON file contains no data: ${absolutePath}`);
    }

    // Flatten records if needed
    const flattenedRecords = flatten
      ? records.map((r) => this.flattenObject(r))
      : records.map((r) => this.objectToArray(r, columnNames));

    // Extract headers from flattened records
    const headers = columnNames || this.extractHeaders(flattenedRecords);

    // Convert to rows format
    const rows = flattenedRecords.map((record) =>
      this.recordToRow(record, headers)
    );

    return {
      headers,
      rows,
      metadata: {
        fileName: path.basename(absolutePath),
        totalRows: rows.length,
        totalCols: headers.length,
        loadedAt: new Date().toISOString(),
      },
    };
  }

  /**
   * Get value by JSONPath-like path
   */
  private getValueByJsonPath(obj: unknown, jsonPath: string): unknown {
    const parts = jsonPath.split('.').filter(Boolean);
    let current: unknown = obj;

    for (const part of parts) {
      if (current === null || current === undefined) {
        return undefined;
      }

      // Handle array index notation like "data[0]"
      const arrayMatch = part.match(/^(\w+)\[(\d+)\]$/);
      if (arrayMatch) {
        const [, key, indexStr] = arrayMatch;
        const arr = (current as Record<string, unknown>)[key];
        if (Array.isArray(arr)) {
          current = arr[parseInt(indexStr, 10)];
        } else {
          return undefined;
        }
      } else if (typeof current === 'object' && current !== null) {
        current = (current as Record<string, unknown>)[part];
      } else {
        return undefined;
      }
    }

    return current;
  }

  /**
   * Normalize data to array format
   */
  private normalizeToArray(data: unknown): unknown[] {
    if (Array.isArray(data)) {
      return data;
    }
    if (data === null || data === undefined) {
      return [];
    }
    return [data];
  }

  /**
   * Flatten a nested object into a single-level object with dot-notation keys
   */
  private flattenObject(obj: unknown, prefix = ''): Record<string, unknown> {
    const result: Record<string, unknown> = {};

    if (typeof obj !== 'object' || obj === null) {
      if (prefix) {
        result[prefix] = obj;
      }
      return result;
    }

    if (Array.isArray(obj)) {
      // For arrays, store as JSON string or join values
      if (prefix) {
        result[prefix] = JSON.stringify(obj);
      }
      return result;
    }

    for (const [key, value] of Object.entries(obj)) {
      const newKey = prefix ? `${prefix}.${key}` : key;

      if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
        // Recursively flatten nested objects
        const nested = this.flattenObject(value, newKey);
        Object.assign(result, nested);
      } else if (Array.isArray(value)) {
        // Store array as JSON string or expand if simple types
        if (value.length > 0 && value.every((v) => typeof v !== 'object')) {
          // Simple array: join as string
          result[newKey] = value.join('; ');
        } else {
          // Object array: flatten each element and merge
          const expanded = value.map((item, index) =>
            this.flattenObject(item, `${newKey}[${index}]`)
          );
          for (const exp of expanded) {
            Object.assign(result, exp);
          }
        }
      } else {
        result[newKey] = value;
      }
    }

    return result;
  }

  /**
   * Extract headers from flattened records
   */
  private extractHeaders(records: Record<string, unknown>[]): string[] {
    const headerSet = new Set<string>();

    for (const record of records) {
      for (const key of Object.keys(record)) {
        headerSet.add(key);
      }
    }

    // Sort headers for consistent output, but keep important ones first
    const headers = Array.from(headerSet).sort((a, b) => {
      // Put common fields first
      const priorityFields = ['id', 'name', '科室', '部门', '时间', 'period', 'date', '月份', '季度'];
      const aPriority = priorityFields.findIndex((f) => a.includes(f));
      const bPriority = priorityFields.findIndex((f) => b.includes(f));

      if (aPriority !== -1 && bPriority !== -1) {
        return aPriority - bPriority;
      }
      if (aPriority !== -1) {
        return -1;
      }
      if (bPriority !== -1) {
        return 1;
      }

      return a.localeCompare(b);
    });

    return headers;
  }

  /**
   * Convert object to array based on column names
   */
  private objectToArray(obj: unknown, columnNames?: string[]): Record<string, unknown> {
    if (typeof obj !== 'object' || obj === null) {
      const result: Record<string, unknown> = {};
      if (columnNames && columnNames.length > 0) {
        result[columnNames[0]] = obj;
      }
      return result;
    }

    if (Array.isArray(obj)) {
      const result: Record<string, unknown> = {};
      if (columnNames && columnNames.length > 0) {
        result[columnNames[0]] = JSON.stringify(obj);
      }
      return result;
    }

    return obj as Record<string, unknown>;
  }

  /**
   * Convert a record object to a row array based on headers
   */
  private recordToRow(
    record: Record<string, unknown>,
    headers: string[]
  ): string[] {
    return headers.map((header) => {
      const value = record[header];
      return this.formatValue(value);
    });
  }

  /**
   * Format a value for DataTable output
   */
  private formatValue(value: unknown): string {
    if (value === null || value === undefined) {
      return '';
    }
    if (typeof value === 'string') {
      return value;
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
      return String(value);
    }
    if (Array.isArray(value)) {
      return JSON.stringify(value);
    }
    if (typeof value === 'object') {
      return JSON.stringify(value);
    }
    return String(value);
  }

  /**
   * Load multiple JSON files and return a map
   */
  async loadMultiple(
    filePaths: string[],
    options?: JsonOptions
  ): Promise<Map<string, DataTable>> {
    const results = new Map<string, DataTable>();

    for (const filePath of filePaths) {
      try {
        const table = await this.load(filePath, options);
        results.set(filePath, table);
      } catch (e) {
        const error = e as Error;
        throw new Error(`Failed to load JSON file ${filePath}: ${error.message}`);
      }
    }

    return results;
  }
}

export default JsonLoader;
