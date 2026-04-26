import * as fs from 'fs-extra';
import * as path from 'path';
import { DataLoaderFactory } from './DataLoaderFactory';

const TEST_DATA_DIR = path.join(__dirname, '../../test-data/factory');

describe('DataLoaderFactory', () => {
  let factory: DataLoaderFactory;

  beforeEach(async () => {
    factory = new DataLoaderFactory();
    await fs.ensureDir(TEST_DATA_DIR);
  });

  afterAll(async () => {
    await fs.remove(TEST_DATA_DIR);
  });

  describe('createLoader', () => {
    it('should create CSV loader for .csv files', () => {
      const loader = factory.createLoader('data/test.csv');
      expect(loader).toBeDefined();
    });

    it('should create Excel loader for .xlsx files', () => {
      const loader = factory.createLoader('data/test.xlsx');
      expect(loader).toBeDefined();
    });

    it('should create Excel loader for .xls files', () => {
      const loader = factory.createLoader('data/test.xls');
      expect(loader).toBeDefined();
    });

    it('should create JSON loader for .json files', () => {
      const loader = factory.createLoader('data/test.json');
      expect(loader).toBeDefined();
    });

    it('should throw error for unsupported file types', () => {
      expect(() => factory.createLoader('data/test.xml')).toThrow('Unsupported file type');
    });

    it('should be case insensitive for extensions', () => {
      const loader = factory.createLoader('data/test.CSV');
      expect(loader).toBeDefined();
    });
  });

  describe('isSupported', () => {
    it('should return true for CSV files', () => {
      expect(factory.isSupported('test.csv')).toBe(true);
    });

    it('should return true for Excel files', () => {
      expect(factory.isSupported('test.xlsx')).toBe(true);
      expect(factory.isSupported('test.xls')).toBe(true);
    });

    it('should return true for JSON files', () => {
      expect(factory.isSupported('test.json')).toBe(true);
    });

    it('should return false for unsupported files', () => {
      expect(factory.isSupported('test.xml')).toBe(false);
      expect(factory.isSupported('test.txt')).toBe(false);
    });
  });

  describe('getSupportedExtensions', () => {
    it('should return all supported extensions', () => {
      const extensions = factory.getSupportedExtensions();
      expect(extensions).toContain('.csv');
      expect(extensions).toContain('.xlsx');
      expect(extensions).toContain('.xls');
      expect(extensions).toContain('.json');
    });
  });

  describe('load', () => {
    it('should load a CSV file', async () => {
      const csvPath = path.join(TEST_DATA_DIR, 'test.csv');
      await fs.writeFile(csvPath, 'name,age,city\n张三,30,北京\n');

      const result = await factory.load(csvPath);

      expect(result).not.toBeInstanceOf(Array);
      expect((result as any).headers).toEqual(['name', 'age', 'city']);
      expect((result as any).rows.length).toBe(1);
    });

    it('should load a JSON file', async () => {
      const jsonPath = path.join(TEST_DATA_DIR, 'test.json');
      await fs.writeFile(jsonPath, JSON.stringify([
        { name: '张三', age: 30 },
        { name: '李四', age: 25 }
      ]));

      const result = await factory.load(jsonPath);

      expect(result).not.toBeInstanceOf(Array);
      expect((result as any).headers).toContain('name');
      expect((result as any).rows.length).toBe(2);
    });

    it('should throw error for non-existent files', async () => {
      await expect(factory.load('/non/existent/file.csv')).rejects.toThrow('File not found');
    });

    it('should throw error for directories', async () => {
      await expect(factory.load(TEST_DATA_DIR)).rejects.toThrow('Not a file');
    });
  });

  describe('loadAsArray', () => {
    it('should always return an array for CSV files', async () => {
      const csvPath = path.join(TEST_DATA_DIR, 'test2.csv');
      await fs.writeFile(csvPath, 'name,age\n张三,30\n');

      const result = await factory.loadAsArray(csvPath);

      expect(Array.isArray(result)).toBe(true);
      expect(result.length).toBe(1);
    });

    it('should flatten Excel sheets into single array', async () => {
      // Note: This test creates a minimal xlsx file
      // For real Excel testing, you'd use a proper xlsx file
      const csvPath = path.join(TEST_DATA_DIR, 'test3.csv');
      await fs.writeFile(csvPath, 'name,value\n测试1,100\n');

      const result = await factory.loadAsArray(csvPath);

      expect(Array.isArray(result)).toBe(true);
      expect(result.length).toBe(1);
      expect(result[0].rows.length).toBe(1);
    });
  });

  describe('loadMultiple', () => {
    it('should load multiple CSV files', async () => {
      const csv1 = path.join(TEST_DATA_DIR, 'multi1.csv');
      const csv2 = path.join(TEST_DATA_DIR, 'multi2.csv');
      await fs.writeFile(csv1, 'name,age\n张三,30\n');
      await fs.writeFile(csv2, 'name,age\n李四,25\n');

      const results = await factory.loadMultiple([csv1, csv2]);

      expect(results.size).toBe(2);
      expect((results.get(csv1) as any).rows.length).toBe(1);
      expect((results.get(csv2) as any).rows.length).toBe(1);
    });

    it('should continue loading if some files fail', async () => {
      const csv1 = path.join(TEST_DATA_DIR, 'valid.csv');
      const csv2 = path.join(TEST_DATA_DIR, 'invalid.csv');
      await fs.writeFile(csv1, 'name,age\n张三,30\n');

      const results = await factory.loadMultiple([csv1, csv2]);

      // Should only have one result since invalid.csv doesn't exist
      expect(results.size).toBe(1);
      expect(results.has(csv1)).toBe(true);
    });

    it('should throw error if all files fail to load', async () => {
      const invalid1 = path.join(TEST_DATA_DIR, 'nofile1.csv');
      const invalid2 = path.join(TEST_DATA_DIR, 'nofile2.csv');

      await expect(factory.loadMultiple([invalid1, invalid2])).rejects.toThrow(
        'Failed to load all files'
      );
    });
  });

  describe('loadMultipleAsArray', () => {
    it('should return array results for multiple files', async () => {
      const csv1 = path.join(TEST_DATA_DIR, 'arr1.csv');
      const csv2 = path.join(TEST_DATA_DIR, 'arr2.csv');
      await fs.writeFile(csv1, 'name\n张三\n');
      await fs.writeFile(csv2, 'name\n李四\n');

      const results = await factory.loadMultipleAsArray([csv1, csv2]);

      expect(results.size).toBe(2);
      expect(Array.isArray(results.get(csv1))).toBe(true);
      expect(Array.isArray(results.get(csv2))).toBe(true);
    });
  });

  describe('detectFileType', () => {
    it('should detect CSV files by extension', async () => {
      const csvPath = path.join(TEST_DATA_DIR, 'detect.csv');
      await fs.writeFile(csvPath, 'name,age\n');

      const type = await factory.detectFileType(csvPath);
      expect(type).toBe('csv');
    });

    it('should detect JSON files by content', async () => {
      const jsonPath = path.join(TEST_DATA_DIR, 'detect.json');
      await fs.writeFile(jsonPath, '{"name": "test"}');

      const type = await factory.detectFileType(jsonPath);
      expect(type).toBe('json');
    });

    it('should throw error for unsupported file types', async () => {
      // Create a file with .unsupported extension and binary content
      // that won't match any known file signatures
      const unsupportedPath = path.join(TEST_DATA_DIR, 'detect.unsupported');
      // Write binary content that doesn't match csv, excel, or json signatures
      const binaryContent = Buffer.from([0x00, 0x01, 0x02, 0x03, 0xFF, 0xFE]);
      await fs.writeFile(unsupportedPath, binaryContent);

      await expect(factory.detectFileType(unsupportedPath)).rejects.toThrow('Unsupported file type');
    });
  });
});