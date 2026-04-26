import * as fs from 'fs-extra';
import * as path from 'path';
import * as XLSX from 'xlsx';
import { ExcelLoader } from './ExcelLoader';

describe('ExcelLoader', () => {
  const loader = new ExcelLoader();
  const testDataDir = path.join(__dirname, '../../data/test');

  beforeAll(async () => {
    await fs.ensureDir(testDataDir);
  });

  afterAll(async () => {
    await fs.remove(testDataDir);
  });

  describe('load', () => {
    it('should load a basic Excel file with one sheet', async () => {
      // Create a test Excel file
      const testFile = path.join(testDataDir, 'test-basic.xlsx');
      const worksheet = [
        ['姓名', '科室', '床位数', '在职人数'],
        ['张三', '内科', 30, 15],
        ['李四', '外科', 25, 12],
        ['王五', '儿科', 20, 10],
      ];
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(worksheet);
      XLSX.utils.book_append_sheet(wb, ws, '科室信息');
      XLSX.writeFile(wb, testFile);

      const result = await loader.load(testFile);

      expect(result).toHaveLength(1);
      expect(result[0].headers).toEqual(['姓名', '科室', '床位数', '在职人数']);
      expect(result[0].rows).toHaveLength(3);
      expect(result[0].metadata.sheetName).toBe('科室信息');
      expect(result[0].metadata.fileName).toBe('test-basic.xlsx');

      await fs.remove(testFile);
    });

    it('should load all sheets when multiple sheets exist', async () => {
      const testFile = path.join(testDataDir, 'test-multi-sheet.xlsx');
      const wb = XLSX.utils.book_new();

      const ws1 = XLSX.utils.aoa_to_sheet([
        ['姓名', '科室'],
        ['张三', '内科'],
      ]);
      XLSX.utils.book_append_sheet(wb, ws1, 'Sheet1');

      const ws2 = XLSX.utils.aoa_to_sheet([
        ['项目', '金额'],
        ['收入', 1000],
        ['支出', 500],
      ]);
      XLSX.utils.book_append_sheet(wb, ws2, '财务');

      XLSX.writeFile(wb, testFile);

      const result = await loader.load(testFile);

      expect(result).toHaveLength(2);
      expect(result[0].metadata.sheetName).toBe('Sheet1');
      expect(result[1].metadata.sheetName).toBe('财务');

      await fs.remove(testFile);
    });

    it('should load a specific sheet by name', async () => {
      const testFile = path.join(testDataDir, 'test-sheet-name.xlsx');
      const wb = XLSX.utils.book_new();

      const ws1 = XLSX.utils.aoa_to_sheet([['Col1'], ['Val1']]);
      XLSX.utils.book_append_sheet(wb, ws1, 'Data1');

      const ws2 = XLSX.utils.aoa_to_sheet([['Col2'], ['Val2']]);
      XLSX.utils.book_append_sheet(wb, ws2, 'Data2');

      XLSX.writeFile(wb, testFile);

      const result = await loader.load(testFile, { sheetName: 'Data2' });

      expect(result).toHaveLength(1);
      expect(result[0].headers).toEqual(['Col2']);
      expect(result[0].rows[0][0]).toBe('Val2');

      await fs.remove(testFile);
    });

    it('should load a specific sheet by index', async () => {
      const testFile = path.join(testDataDir, 'test-sheet-index.xlsx');
      const wb = XLSX.utils.book_new();

      const ws1 = XLSX.utils.aoa_to_sheet([['First']]);
      XLSX.utils.book_append_sheet(wb, ws1, 'Sheet0');

      const ws2 = XLSX.utils.aoa_to_sheet([['Second']]);
      XLSX.utils.book_append_sheet(wb, ws2, 'Sheet1');

      XLSX.writeFile(wb, testFile);

      const result = await loader.load(testFile, { sheetIndex: 1 });

      expect(result).toHaveLength(1);
      expect(result[0].headers).toEqual(['Second']);

      await fs.remove(testFile);
    });

    it('should handle empty cells correctly', async () => {
      const testFile = path.join(testDataDir, 'test-empty.xlsx');
      const worksheet = [
        ['姓名', '职称', '备注'],
        ['张三', '主任医师', ''],
        ['李四', '', '无'],
      ];
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(worksheet);
      XLSX.utils.book_append_sheet(wb, ws, 'test');
      XLSX.writeFile(wb, testFile);

      const result = await loader.load(testFile);

      expect(result[0].rows[0]).toEqual(['张三', '主任医师', '']);
      expect(result[0].rows[1]).toEqual(['李四', '', '无']);

      await fs.remove(testFile);
    });

    it('should skip empty rows when skipEmptyRows is true', async () => {
      const testFile = path.join(testDataDir, 'test-skip-empty.xlsx');
      const worksheet = [
        ['姓名', '科室'],
        ['张三', '内科'],
        ['', ''],
        ['李四', '外科'],
      ];
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(worksheet);
      XLSX.utils.book_append_sheet(wb, ws, 'test');
      XLSX.writeFile(wb, testFile);

      const result = await loader.load(testFile, { skipEmptyRows: true });

      expect(result[0].rows).toHaveLength(2);
      expect(result[0].rows[0][0]).toBe('张三');
      expect(result[0].rows[1][0]).toBe('李四');

      await fs.remove(testFile);
    });

    it('should include empty rows when skipEmptyRows is false', async () => {
      const testFile = path.join(testDataDir, 'test-keep-empty.xlsx');
      const worksheet = [
        ['姓名', '科室'],
        ['张三', '内科'],
        ['', ''],
        ['李四', '外科'],
      ];
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(worksheet);
      XLSX.utils.book_append_sheet(wb, ws, 'test');
      XLSX.writeFile(wb, testFile);

      const result = await loader.load(testFile, { skipEmptyRows: false });

      expect(result[0].rows).toHaveLength(3);
      expect(result[0].rows[1]).toEqual(['', '']);

      await fs.remove(testFile);
    });

    it('should throw error when file does not exist', async () => {
      await expect(
        loader.load('/non/existent/file.xlsx')
      ).rejects.toThrow('Excel file not found');
    });

    it('should handle numeric values correctly', async () => {
      const testFile = path.join(testDataDir, 'test-numeric.xlsx');
      const worksheet = [
        ['床位数', '在职人数', '床位利用率'],
        [30, 15, 0.85],
        [25, 12, 0.92],
      ];
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(worksheet);
      XLSX.utils.book_append_sheet(wb, ws, 'test');
      XLSX.writeFile(wb, testFile);

      const result = await loader.load(testFile);

      expect(result[0].rows[0][0]).toBe('30');
      expect(result[0].rows[0][2]).toBe('0.85');

      await fs.remove(testFile);
    });

    it('should apply column mapping', async () => {
      const testFile = path.join(testDataDir, 'test-mapping.xlsx');
      const worksheet = [
        ['department_name', 'bed_count', 'staff_number'],
        ['内科', 30, 15],
      ];
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(worksheet);
      XLSX.utils.book_append_sheet(wb, ws, 'test');
      XLSX.writeFile(wb, testFile);

      const result = await loader.load(testFile, {
        columnMapping: {
          department_name: '科室名称',
          bed_count: '床位数',
          staff_number: '在职人数',
        },
      });

      expect(result[0].headers).toEqual(['科室名称', '床位数', '在职人数']);

      await fs.remove(testFile);
    });

    it('should perform fuzzy column name matching', async () => {
      const testFile = path.join(testDataDir, 'test-fuzzy.xlsx');
      const worksheet = [
        ['科室名称', '床位数量'],
        ['内科', 30],
      ];
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(worksheet);
      XLSX.utils.book_append_sheet(wb, ws, 'test');
      XLSX.writeFile(wb, testFile);

      const result = await loader.load(testFile, {
        columnMapping: {
          '科室': '科室名称',
          'bed': '床位数量',
        },
      });

      // Should fuzzy match
      expect(result[0].headers[0]).toBe('科室名称');

      await fs.remove(testFile);
    });
  });

  describe('getSheetNames', () => {
    it('should return sheet names without loading full data', async () => {
      const testFile = path.join(testDataDir, 'test-sheets.xlsx');
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a']]), 'Sheet1');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['b']]), 'Sheet2');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['c']]), 'Sheet3');
      XLSX.writeFile(wb, testFile);

      const names = await loader.getSheetNames(testFile);

      expect(names).toEqual(['Sheet1', 'Sheet2', 'Sheet3']);

      await fs.remove(testFile);
    });

    it('should throw error when file does not exist', async () => {
      await expect(loader.getSheetNames('/non/existent.xlsx')).rejects.toThrow(
        'Excel file not found'
      );
    });
  });

  describe('metadata', () => {
    it('should include correct metadata', async () => {
      const testFile = path.join(testDataDir, 'test-metadata.xlsx');
      const worksheet = [
        ['列1', '列2', '列3'],
        ['a', 'b', 'c'],
        ['d', 'e', 'f'],
      ];
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(worksheet);
      XLSX.utils.book_append_sheet(wb, ws, '元数据测试');
      XLSX.writeFile(wb, testFile);

      const result = await loader.load(testFile);

      expect(result[0].metadata.fileName).toBe('test-metadata.xlsx');
      expect(result[0].metadata.sheetName).toBe('元数据测试');
      expect(result[0].metadata.totalRows).toBe(2);
      expect(result[0].metadata.totalCols).toBe(3);
      expect(result[0].metadata.loadedAt).toBeDefined();

      await fs.remove(testFile);
    });
  });
});
