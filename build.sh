#!/bin/bash
# ============================================================
# 监管数据上报完整性自检与逻辑矛盾预警系统 - 构建脚本
# 用法: ./build.sh
# ============================================================

set -e

echo "=========================================="
echo "Regulatory Data Quality Sentinel - Build"
echo "=========================================="

# 清理旧的构建产物
echo "[1/4] 清理旧的构建产物..."
rm -rf dist/
mkdir -p dist/

# TypeScript 编译
echo "[2/4] 编译 TypeScript..."
npx tsc

# 复制静态资源
echo "[3/4] 复制静态资源..."
mkdir -p dist/templates
mkdir -p dist/data

cp templates/report.html dist/templates/
cp data/*.csv dist/data/ 2>/dev/null || true
cp data/*.xlsx dist/data/ 2>/dev/null || true
cp data/*.json dist/data/ 2>/dev/null || true
cp buymeacoffee.png dist/ 2>/dev/null || true

# 复制 .gitignore 中的相关文件（如有）
cp package.json dist/ 2>/dev/null || true

echo "[4/4] 验证构建产物..."
if [ ! -f "dist/cli/index.js" ]; then
    echo "错误: dist/cli/index.js 未生成"
    exit 1
fi

echo "=========================================="
echo "构建完成！"
echo "  - 编译产物: dist/"
echo "  - 静态资源: dist/templates/, dist/data/"
echo "  - CLI 入口: dist/cli/index.js"
echo ""
echo "使用示例:"
echo "  node dist/cli/index.js detect --data data/ --rules data/default-rules.json"
echo "=========================================="