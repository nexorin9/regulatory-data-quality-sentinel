import * as fs from 'fs-extra';
import * as path from 'path';
import { CsvLoader } from './CsvLoader';

const TEST_DATA_DIR = path.join(__dirname, '../../test-data/csv');

describe('CsvLoader', () => {
  beforeAll(async () => {
    await fs.ensureDir(TEST_DATA_DIR);
  });

  afterAll(async () => {
    await fs.remove(TEST_DATA_DIR);
  });

  describe('load', () => {
    it('should load a simple CSV file', async () => {
      const csvPath = path.join(TEST_DATA_DIR, 'simple.csv');
      await fs.writeFile(csvPath, 'name,age,city\n张三,30,北京\n李四,25,上海\n');

      const loader = new CsvLoader();
      const result = await loader.load(csvPath);

      expect(result.headers).toEqual(['name', 'age', 'city']);
      expect(result.rows.length).toBe(2);
      expect(result.rows[0]).toEqual(['张三', '30', '北京']);
      expect(result.metadata.fileName).toBe('simple.csv');
      expect(result.metadata.totalRows).toBe(2);
      expect(result.metadata.totalCols).toBe(3);
    });

    it('should handle CSV with custom delimiter', async () => {
      const csvPath = path.join(TEST_DATA_DIR, 'semicolon.csv');
      await fs.writeFile(csvPath, 'name;age;city\n张三;30;北京\n');

      const loader = new CsvLoader();
      const result = await loader.load(csvPath, { delimiter: ';' });

      expect(result.headers).toEqual(['name', 'age', 'city']);
      expect(result.rows[0]).toEqual(['张三', '30', '北京']);
    });

    it('should skip empty rows when skipEmptyRows is true', async () => {
      const csvPath = path.join(TEST_DATA_DIR, 'empty-rows.csv');
      await fs.writeFile(csvPath, 'name,age\n张三,30\n\n李四,25\n');

      const loader = new CsvLoader();
      const result = await loader.load(csvPath, { skipEmptyRows: true });

      expect(result.rows.length).toBe(2);
    });

    it('should handle custom column names', async () => {
      const csvPath = path.join(TEST_DATA_DIR, 'no-header.csv');
      await fs.writeFile(csvPath, '张三,30,北京\n李四,25,上海\n');

      const loader = new CsvLoader();
      const result = await loader.load(csvPath, {
        columnNames: ['姓名', '年龄', '城市']
      });

      expect(result.headers).toEqual(['姓名', '年龄', '城市']);
      expect(result.rows[0]).toEqual(['张三', '30', '北京']);
    });

    it('should trim fields when trimFields is true', async () => {
      const csvPath = path.join(TEST_DATA_DIR, 'spaces.csv');
      await fs.writeFile(csvPath, ' name , age , city \n 张三 , 30 , 北京 \n');

      const loader = new CsvLoader();
      const result = await loader.load(csvPath, { trimFields: true });

      expect(result.headers).toEqual(['name', 'age', 'city']);
      expect(result.rows[0]).toEqual(['张三', '30', '北京']);
    });

    it('should handle quoted CSV fields', async () => {
      const csvPath = path.join(TEST_DATA_DIR, 'quoted.csv');
      await fs.writeFile(csvPath, 'name,city,remark\n"张三","北京,市中心","测试"');

      const loader = new CsvLoader();
      const result = await loader.load(csvPath);

      expect(result.rows[0][0]).toBe('张三');
      expect(result.rows[0][1]).toBe('北京,市中心');
      expect(result.rows[0][2]).toBe('测试');
    });

    it('should handle escaped quotes in CSV', async () => {
      const csvPath = path.join(TEST_DATA_DIR, 'escaped-quotes.csv');
      await fs.writeFile(csvPath, 'name,remark\n"张三","他说""你好"""\n');

      const loader = new CsvLoader();
      const result = await loader.load(csvPath);

      expect(result.rows[0][0]).toBe('张三');
      expect(result.rows[0][1]).toBe('他说"你好"');
    });

    it('should convert various null representations to empty string', async () => {
      const csvPath = path.join(TEST_DATA_DIR, 'nulls.csv');
      await fs.writeFile(csvPath, 'name,age,city\n张三,NULL,北京\n,null,上海\n,-,广州\n');

      const loader = new CsvLoader();
      const result = await loader.load(csvPath);

      expect(result.rows[0][1]).toBe(''); // NULL -> ''
      expect(result.rows[1][0]).toBe(''); // null -> ''
      expect(result.rows[2][1]).toBe(''); // '-' -> ''
    });

    it('should throw error when file does not exist', async () => {
      const loader = new CsvLoader();
      await expect(loader.load('/non/existent/file.csv'))
        .rejects.toThrow('CSV file not found');
    });

    it('should throw error when CSV is empty', async () => {
      const csvPath = path.join(TEST_DATA_DIR, 'empty.csv');
      await fs.writeFile(csvPath, '');

      const loader = new CsvLoader();
      await expect(loader.load(csvPath))
        .rejects.toThrow('CSV file is empty or has no valid rows');
    });
  });

  describe('delimiter detection', () => {
    it('should auto-detect tab delimiter', async () => {
      const csvPath = path.join(TEST_DATA_DIR, 'tab-delimited.csv');
      await fs.writeFile(csvPath, 'name\tage\tcity\n张三\t30\t北京\n');

      const loader = new CsvLoader();
      const result = await loader.load(csvPath);

      expect(result.headers).toEqual(['name', 'age', 'city']);
    });

    it('should auto-detect semicolon delimiter', async () => {
      const csvPath = path.join(TEST_DATA_DIR, 'semicolon-auto.csv');
      await fs.writeFile(csvPath, 'name;age;city\n张三;30;北京\n');

      const loader = new CsvLoader();
      const result = await loader.load(csvPath);

      expect(result.headers).toEqual(['name', 'age', 'city']);
    });
  });

  describe('getColumnStats', () => {
    it('should return correct column statistics', async () => {
      const csvPath = path.join(TEST_DATA_DIR, 'stats-test.csv');
      await fs.writeFile(csvPath, 'name,age,score\n张三,30,95\n李四,25,\n王五,,80\n');

      const loader = new CsvLoader();
      const result = await loader.load(csvPath);

      const ageStats = CsvLoader.getColumnStats(result, 1);
      expect(ageStats.nullCount).toBe(1); // empty string for 王五's age

      const scoreStats = CsvLoader.getColumnStats(result, 2);
      expect(scoreStats.nullCount).toBe(1); // empty string for 李四's score
    });
  });
});
