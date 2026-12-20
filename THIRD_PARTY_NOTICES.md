# 第三方软件声明

网络问辩的原创代码和随附原创资料按 MITNC-1.0 许可证提供。第三方组件保留各自的版权、许可和声明。使用云端服务还需遵守相应服务商的条款。

## Windows 学生便携版

| 组件 | 在解压目录中查看许可 |
|---|---|
| CPython 与标准库 | `runtime/LICENSE.txt` |
| React、React DOM、Scheduler、Lucide React | `资料/第三方许可/`，含 MIT 和 ISC 声明 |
| Python 依赖 | `runtime/Lib/site-packages/` 中各发行包的 `.dist-info` 目录，含元数据及随包许可文件 |
| cryptography 及其后端、cffi、pycparser | 随包运行环境相应发行包的 .dist-info 目录及 licenses 子目录 |
| pypdfium2、PDFium 及相关组件 | `runtime/Lib/site-packages/pypdfium2-*.dist-info/licenses/` 下的 `LICENSES` 与 `BUILD_LICENSES` |

PDF 预览和文本读取通过 [pypdfium2](https://github.com/pypdfium2-team/pypdfium2#licensing) 调用 PDFium。打包脚本保留发行包附带的许可文件，包含 PDFium 的 BSD 风格许可与各依赖声明。重新分发时请同时保留这些文件和项目根目录中的 LICENSE。

## 从源码构建

完整依赖版本记录在 `requirements.txt`、`requirements-student.txt` 与 `frontend/package-lock.json`。课程管理版的统计图表使用 Apache ECharts，相关许可随 npm 依赖提供。学生程序无需安装或运行本地语言模型。仓库不附带 Packet Tracer、商业软件安装包或云服务凭据。

## Packet Tracer 工程预览

工程格式兼容性参照[公开的格式说明](https://github.com/aacanadaa/packet-tracer-pkt-format/blob/main/docs/FORMAT_SPECIFICATION.md)。代码仅实现网络文件读取。软件未附带 Cisco 模拟器、设备模板或学生工程。以下浏览器依赖已构建进两版网页。

### twofish-ts 1.0.2

~~~text
MIT License

Copyright (c) Logan R. Kearsley

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
~~~

### saxes 6.0.0

~~~text
The ISC License

Copyright (c) Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR
IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

====

The following license is the one that governed sax, from which saxes
was forked. Isaac Schlueter is not *directly* involved with saxes so
don't go bugging him for saxes issues.

The ISC License

Copyright (c) Isaac Z. Schlueter and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR
IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

====

`String.fromCodePoint` by Mathias Bynens is no longer used, but it can
still be found in old commits. It was once used according to terms of
MIT License, as follows:

    Copyright Mathias Bynens <https://mathiasbynens.be/>

    Permission is hereby granted, free of charge, to any person obtaining
    a copy of this software and associated documentation files (the
    "Software"), to deal in the Software without restriction, including
    without limitation the rights to use, copy, modify, merge, publish,
    distribute, sublicense, and/or sell copies of the Software, and to
    permit persons to whom the Software is furnished to do so, subject to
    the following conditions:

    The above copyright notice and this permission notice shall be
    included in all copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
    EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
    MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
    NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
    LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
    OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
    WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
~~~

### xmlchars 2.2.0

~~~text
Copyright Louis-Dominique Dubeau and contributors to xmlchars

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
~~~

## OpenPacketLab teaching engine

The bundled offline simulation library in frontend/src/opl.js is a modified build of OpenPacketLab (Apache-2.0), based on Lin8x/OpenPacketLab 38aff47724178091911491c5fc2221f8007c941c. Copyright 2026 The OpenPacketLab contributors. Teaching simulation changes by 包头师范学院-人工智能科研虚拟教研室、计算机网络课程教学团队 (2026). The teaching team’s own service probes are licensed under MITNC-1.0. The library retains its separate licenses. See frontend/licenses/OpenPacketLab for LICENSE, NOTICE and PROBES-LICENSE (资料/第三方许可/OpenPacketLab in the student distribution). This independent model is not endorsed by Cisco. No Cisco software is included.

