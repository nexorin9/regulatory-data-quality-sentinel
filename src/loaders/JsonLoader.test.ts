import * as fs from 'fs-extra';
import * as path from 'path';
import { JsonLoader } from './JsonLoader';

describe('JsonLoader', () => {
  const loader = new JsonLoader();
  const testDataDir = path.join(__dirname, '../../test-data/json');

  beforeAll(async () => {
    await fs.ensureDir(testDataDir);
  });

  afterAll(async () => {
    await fs.remove(testDataDir);
  });

  describe('load', () => {
    it('should load a simple JSON file with array', async () => {
      const testFile = path.join(testDataDir, 'simple-array.json');
      const data = [
        { id: 1, name: '科室A', value: 100 },
        { id: 2, name: '科室B', value: 200 },
      ];
      await fs.writeJSON(testFile, data);

      const result = await loader.load(testFile);

      expect(result.headers).toContain('id');
      expect(result.headers).toContain('name');
      expect(result.headers).toContain('value');
      expect(result.rows.length).toBe(2);
      expect(result.metadata.fileName).toBe('simple-array.json');
    });

    it('should load a simple JSON file with object', async () => {
      const testFile = path.join(testDataDir, 'simple-object.json');
      const data = { id: 1, name: '测试', value: 100 };
      await fs.writeJSON(testFile, data);

      const result = await loader.load(testFile);

      expect(result.headers).toContain('id');
      expect(result.headers).toContain('name');
      expect(result.headers).toContain('value');
      expect(result.rows.length).toBe(1);
    });

    it('should flatten nested objects', async () => {
      const testFile = path.join(testDataDir, 'nested.json');
      const data = [
        {
          id: 1,
          department: { name: '内科', code: '01' },
          metrics: { revenue: 1000, patients: 50 },
        },
      ];
      await fs.writeJSON(testFile, data);

      const result = await loader.load(testFile, { flatten: true });

      expect(result.headers).toContain('id');
      expect(result.headers).toContain('department.name');
      expect(result.headers).toContain('department.code');
      expect(result.headers).toContain('metrics.revenue');
      expect(result.headers).toContain('metrics.patients');
      expect(result.rows[0]).toContain('内科');
      expect(result.rows[0]).toContain('01');
    });

    it('should navigate by dataPath', async () => {
      const testFile = path.join(testDataDir, 'nested-path.json');
      const data = {
        report: {
          indicators: [
            { id: 1, name: '指标A', value: 100 },
            { id: 2, name: '指标B', value: 200 },
          ],
        },
      };
      await fs.writeJSON(testFile, data);

      const result = await loader.load(testFile, { dataPath: 'report.indicators' });

      expect(result.rows.length).toBe(2);
      expect(result.headers).toContain('id');
      expect(result.headers).toContain('name');
    });

    it('should navigate by dataPath with array index', async () => {
      const testFile = path.join(testDataDir, 'array-index.json');
      const data = {
        reports: [
          { items: [{ id: 1 }, { id: 2 }] },
          { items: [{ id: 3 }] },
        ],
      };
      await fs.writeJSON(testFile, data);

      const result = await loader.load(testFile, { dataPath: 'reports[0].items' });

      expect(result.rows.length).toBe(2);
    });

    it('should expand arrays of objects into multiple rows', async () => {
      const testFile = path.join(testDataDir, 'array-objects.json');
      const data = {
        data: [
          { month: '2024-01', patients: 100, revenue: 5000 },
          { month: '2024-02', patients: 120, revenue: 6000 },
        ],
      };
      await fs.writeJSON(testFile, data);

      const result = await loader.load(testFile, { dataPath: 'data' });

      expect(result.rows.length).toBe(2);
      expect(result.headers).toContain('month');
      expect(result.headers).toContain('patients');
      expect(result.headers).toContain('revenue');
    });

    it('should use custom column names', async () => {
      const testFile = path.join(testDataDir, 'custom-cols.json');
      const data = [{ a: 1, b: 2, c: 3 }];
      await fs.writeJSON(testFile, data);

      const result = await loader.load(testFile, { columnNames: ['colA', 'colB', 'colC'] });

      expect(result.headers).toEqual(['colA', 'colB', 'colC']);
    });

    it('should throw error for non-existent file', async () => {
      await expect(loader.load('/non/existent/file.json')).rejects.toThrow(
        'JSON file not found'
      );
    });

    it('should throw error for invalid JSON', async () => {
      const testFile = path.join(testDataDir, 'invalid.json');
      await fs.writeFile(testFile, '{ invalid json }');

      await expect(loader.load(testFile)).rejects.toThrow('Invalid JSON file');
    });

    it('should throw error for empty JSON array', async () => {
      const testFile = path.join(testDataDir, 'empty-array.json');
      await fs.writeJSON(testFile, []);

      await expect(loader.load(testFile)).rejects.toThrow('contains no data');
    });

    it('should include correct metadata', async () => {
      const testFile = path.join(testDataDir, 'metadata-test.json');
      await fs.writeJSON(testFile, [{ id: 1 }]);

      const result = await loader.load(testFile);

      expect(result.metadata.fileName).toBe('metadata-test.json');
      expect(result.metadata.totalRows).toBe(1);
      expect(result.metadata.totalCols).toBe(1);
      expect(result.metadata.loadedAt).toBeDefined();
    });
  });

  describe('loadMultiple', () => {
    it('should load multiple JSON files', async () => {
      const file1 = path.join(testDataDir, 'multi1.json');
      const file2 = path.join(testDataDir, 'multi2.json');
      await fs.writeJSON(file1, [{ id: 1 }]);
      await fs.writeJSON(file2, [{ id: 2 }]);

      const result = await loader.loadMultiple([file1, file2]);

      expect(result.size).toBe(2);
      expect(result.get(file1)?.rows.length).toBe(1);
      expect(result.get(file2)?.rows.length).toBe(1);
    });
  });
});
