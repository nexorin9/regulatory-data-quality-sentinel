import * as fs from 'fs-extra';
import * as path from 'path';
import * as XLSX from 'xlsx';
import { DataTable, ExcelOptions } from '../types';

/**
 * Excel Loader - parses Excel files (.xlsx/.xls) with multi-sheet support,
 * column mapping, and date handling
 */
export class ExcelLoader {
  /**
   * Load an Excel file and return DataTable array (one per sheet)
   */
  async load(filePath: string, options?: ExcelOptions): Promise<DataTable[]> {
    const absolutePath = path.resolve(filePath);

    if (!(await fs.pathExists(absolutePath))) {
      throw new Error(`Excel file not found: ${absolutePath}`);
    }

    const stats = await fs.stat(absolutePath);
    if (!stats.isFile()) {
      throw new Error(`Not a file: ${absolutePath}`);
    }

    const workbook = XLSX.readFile(absolutePath, {
      cellDates: true,
      cellNF: true,
      sheetStubs: true,
    });

    const sheetNames = workbook.SheetNames;
    if (sheetNames.length === 0) {
      throw new Error(`No sheets found in Excel file: ${absolutePath}`);
    }

    // Determine which sheets to load
    const sheetsToLoad = this.selectSheets(sheetNames, options);

    const results: DataTable[] = [];

    for (const sheetName of sheetsToLoad) {
      const worksheet = workbook.Sheets[sheetName];
      if (!worksheet) {
        continue;
      }

      const dataTable = this.parseSheet(worksheet, absolutePath, sheetName, options);
      results.push(dataTable);
    }

    return results;
  }

  /**
   * Select sheets to load based on options
   */
  private selectSheets(sheetNames: string[], options?: ExcelOptions): string[] {
    if (!options?.sheetName && options?.sheetIndex === undefined) {
      // Return all sheets if no specific sheet is requested
      return sheetNames;
    }

    if (options.sheetName) {
      // Match sheet name exactly or partially
      const matched = sheetNames.filter(
        (name) => name === options.sheetName || name.includes(options.sheetName!)
      );
      return matched.length > 0 ? matched : sheetNames;
    }

    if (options.sheetIndex !== undefined) {
      if (options.sheetIndex >= 0 && options.sheetIndex < sheetNames.length) {
        return [sheetNames[options.sheetIndex]];
      }
      // Invalid index, return first sheet
      return [sheetNames[0]];
    }

    return sheetNames;
  }

  /**
   * Parse a single worksheet into a DataTable
   */
  private parseSheet(
    worksheet: XLSX.WorkSheet,
    filePath: string,
    sheetName: string,
    options?: ExcelOptions
  ): DataTable {
    // Convert worksheet to JSON array of arrays
    const rawData = XLSX.utils.sheet_to_json(worksheet, {
      defval: '', // Default value for empty cells
      header: 1, // Return array of arrays instead of objects
      blankrows: false,
    }) as (string | number | null | undefined)[][];

    if (rawData.length === 0) {
      return {
        headers: [],
        rows: [],
        metadata: {
          fileName: path.basename(filePath),
          sheetName,
          totalRows: 0,
          totalCols: 0,
          loadedAt: new Date().toISOString(),
        },
      };
    }

    // First row is headers
    let headers = (rawData[0] || []).map((h) => String(h ?? '').trim());

    // If custom column names are provided via options, use them
    if (options?.columnMapping) {
      headers = this.applyColumnMapping(headers, options.columnMapping);
    }

    // Remove the header row from data
    const dataRows = rawData.slice(1);

    // Process and normalize rows
    const processedRows = this.processRows(dataRows, headers, options?.skipEmptyRows ?? true);

    return {
      headers,
      rows: processedRows,
      metadata: {
        fileName: path.basename(filePath),
        sheetName,
        totalRows: processedRows.length,
        totalCols: headers.length,
        loadedAt: new Date().toISOString(),
      },
    };
  }

  /**
   * Apply column mapping with fuzzy matching
   */
  private applyColumnMapping(
    headers: string[],
    columnMapping: Record<string, string>
  ): string[] {
    return headers.map((header) => {
      // Direct match
      if (columnMapping[header]) {
        return columnMapping[header];
      }

      // Case-insensitive match
      const lowerHeader = header.toLowerCase();
      for (const [key, value] of Object.entries(columnMapping)) {
        if (key.toLowerCase() === lowerHeader) {
          return value;
        }
      }

      // Fuzzy match: check if header contains the key or vice versa
      for (const [key, value] of Object.entries(columnMapping)) {
        if (
          header.includes(key) ||
          key.includes(header) ||
          this.fuzzyMatch(header, key)
        ) {
          return value;
        }
      }

      return header;
    });
  }

  /**
   * Simple fuzzy string matching for Chinese column names
   */
  private fuzzyMatch(str1: string, str2: string): boolean {
    const normalize = (s: string) =>
      s.toLowerCase().replace(/[_\s-]/g, '');

    const n1 = normalize(str1);
    const n2 = normalize(str2);

    // Check if one contains the other
    if (n1.includes(n2) || n2.includes(n1)) {
      return true;
    }

    // Check for common Chinese abbreviations
    const abbreviations: [string, string][] = [
      ['科室', 'department'],
      ['名称', 'name'],
      ['编码', 'code'],
      ['床位', 'bed'],
      ['人数', 'count'],
      ['数量', 'count'],
      ['金额', 'amount'],
      ['日期', 'date'],
      ['时间', 'time'],
      ['月份', 'month'],
      ['季度', 'quarter'],
      ['年度', 'year'],
    ];

    for (const [cn, en] of abbreviations) {
      if (
        (str1.includes(cn) && en.includes(n2)) ||
        (str2.includes(cn) && en.includes(n1))
      ) {
        return true;
      }
    }

    return false;
  }

  /**
   * Process rows: handle empty cells, merged cells, date fields
   */
  private processRows(
    dataRows: (string | number | null | undefined)[][],
    headers: string[],
    skipEmptyRows: boolean
  ): string[][] {
    const result: string[][] = [];

    for (const row of dataRows) {
      // Convert all values to strings
      const processedRow = row.map((cell) => this.processCell(cell));

      // Skip completely empty rows if configured
      if (skipEmptyRows && processedRow.every((cell) => !cell || cell.trim() === '')) {
        continue;
      }

      // Ensure row has the same number of columns as headers
      while (processedRow.length < headers.length) {
        processedRow.push('');
      }

      // Trim extra columns
      const trimmedRow = processedRow.slice(0, headers.length);

      result.push(trimmedRow);
    }

    return result;
  }

  /**
   * Process a single cell value
   */
  private processCell(cell: string | number | null | undefined): string {
    if (cell === null || cell === undefined) {
      return '';
    }

    // Handle Excel date objects
    if (typeof cell === 'number' && cell > 25569 && cell < 2958465) {
      // Excel serial date range (1900-1970 epoch adjustment)
      const date = this.excelDateToJSDate(cell);
      return date ? this.formatDate(date) : String(cell);
    }

    // Handle Date objects (cell could be a Date when read from Excel with cellDates: true)
    const cellValue = cell as unknown;
    if (
      typeof cellValue === 'object' &&
      cellValue !== null &&
      Object.prototype.toString.call(cellValue) === '[object Date]'
    ) {
      return this.formatDate(cellValue as Date);
    }

    // Convert to string
    return String(cell).trim();
  }

  /**
   * Convert Excel serial date to JavaScript Date
   */
  private excelDateToJSDate(serial: number): Date | null {
    // Excel's epoch is January 1, 1900 (but Excel has a bug treating 1900 as leap year)
    const excelEpoch = new Date(1899, 11, 30); // December 30, 1899
    return new Date(excelEpoch.getTime() + serial * 86400000);
  }

  /**
   * Format date consistently
   */
  private formatDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Get list of sheet names without loading full data
   */
  async getSheetNames(filePath: string): Promise<string[]> {
    const absolutePath = path.resolve(filePath);

    if (!(await fs.pathExists(absolutePath))) {
      throw new Error(`Excel file not found: ${absolutePath}`);
    }

    const workbook = XLSX.readFile(absolutePath, { bookSheets: true });
    return workbook.SheetNames;
  }
}

export default ExcelLoader;
