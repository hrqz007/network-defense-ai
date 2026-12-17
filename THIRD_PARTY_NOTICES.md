# 第三方软件声明

网络问辩的原创代码和随附原创资料按 MIT 许可证提供。第三方组件保留各自的版权、许可和声明。使用云端服务还需遵守相应服务商的条款。

## Windows 学生便携版

| 组件 | 在解压目录中查看许可 |
|---|---|
| CPython 与标准库 | `runtime/LICENSE.txt` |
| React、React DOM、Scheduler、Lucide React | `资料/第三方许可/`，含 MIT 和 ISC 声明 |
| Python 依赖 | `runtime/Lib/site-packages/` 中各发行包的 `.dist-info` 目录，含元数据及随包许可文件 |
| pypdfium2、PDFium 及相关组件 | `runtime/Lib/site-packages/pypdfium2-*.dist-info/licenses/` 下的 `LICENSES` 与 `BUILD_LICENSES` |

PDF 预览和文本读取通过 [pypdfium2](https://github.com/pypdfium2-team/pypdfium2#licensing) 调用 PDFium。打包脚本保留发行包附带的许可文件，包含 PDFium 的 BSD 风格许可与各依赖声明。重新分发时请同时保留这些文件和项目根目录中的 LICENSE。

## 从源码构建

完整依赖版本记录在 `requirements.txt`、`requirements-student.txt` 与 `frontend/package-lock.json`。课程管理版的统计图表使用 Apache ECharts，相关许可随 npm 依赖提供。学生程序无需安装或运行本地语言模型。仓库不附带 Packet Tracer、商业软件安装包或云服务凭据。
