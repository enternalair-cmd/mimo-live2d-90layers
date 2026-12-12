# MiMo-chan 90-Layer Live2D & Zero-SDK WebGL2 Studio

<p align="center">
  <img src="./docs/preview_banner.jpg" alt="MiMo-chan 90-Layer Live2D Preview" width="960" />
</p>

<p align="center">
  <b>单张 AI 立绘 → 90 层精细拆件 PSD + 零 SDK WebGL2 实时物理与本地面捕工作台</b><br/>
  <i>1 Single AI Illustration → 90-Layer PSD + Zero-SDK WebGL2 Studio with 4-Bone Physics & Local ARKit 52 Face Tracking</i>
</p>

---

## ✨ 项目亮点

- **90 层完整分组可编辑 PSD**（[`psd/mimo_live2d_90layers.psd`](./psd/mimo_live2d_90layers.psd)，`6.25 MB`）：包含无五官补绘脸模、完整后衣领与齐颈短后发、9 层果冻眼微层、15 层 AIUEO 口腔（含牙齿/舌头独立遮罩）、以及 5 套模块化可替换手势袖臂。
- **零 SDK 原生 WebGL2 驱动引擎**（`17,296` 三角网格，**90–180 FPS 帧率无关稳定物理**）：
  - **4 骨骼旋转脊柱双马尾**：临界阻尼惯性尾迹，高刷屏零乱甩、零断尾、零重影；
  - **硬件 Stencil 遮罩**：眼白裁切虹膜/高光、口腔裁切舌齿、脸模裁切腮红、颈部 Hermite 连续形变不断层；
  - **1D / 4×4 贝塞尔曲面形变**：柔和眉弓、睫毛眨眼折曲、百褶裙与发带/玩偶物理摆动；
  - **5 套动作 × 6 种表情 × AIUEO 唇形**：支持默认持兔、元气招手、比耶卖萌、元气点赞、俏皮戳脸、双手欢呼。
- **100% 本地离线面捕 & 零隐私上传**：内置本地 MediaPipe ARKit 52 WASM 与权重文件（`./mediapipe/`），**全程零外部 CDN 请求、零视频/音频上传**，自带隐私点云预览模式与麦克风实时 AIUEO 口型驱动。

---

## 🚀 三种快速试玩方式

### 方式一：零代码开箱即玩（推荐普通观众）
1. 前往本仓库右侧 [**Releases**](../../releases) 下载最新版的 **`mimo-live2d-studio-static.zip`**（约 15 MB）；
2. 解压到本地任意文件夹；
3. **Windows** 直接双击 **`双击启动预览.bat`**（自动在 `http://127.0.0.1:8765/` 启动本地服务并打开浏览器）；  
   **macOS / Linux** 在终端执行 `chmod +x start_mac_linux.sh && ./start_mac_linux.sh`。

> 💡 提示：请勿直接双击 `index.html`，浏览器的 `file://` 安全策略会拦截本地模型与面捕 WASM 加载。启动脚本仅绑定本机回环地址 `127.0.0.1`，不会暴露到局域网或公网。

### 方式二：直接下载 90 层 PSD 源文件（Live2D 模型师 / 学习拆件）
- 直接下载仓库内的 [`psd/mimo_live2d_90layers.psd`](./psd/mimo_live2d_90layers.psd)（或在 Releases 中下载），支持 Photoshop 与 Live2D Cubism 直接打开研究全部 90 层命名分组与遮挡补绘结构。

### 方式三：源码开发与自定义（前端 / 技术开发者）
```bash
git clone <你的仓库地址>
cd mimo-live2d-90layers/studio
npm install
npm run dev
# 浏览器打开 http://127.0.0.1:5173/
```

生产构建静态包：
```bash
cd studio
npm run build
# 输出位于 studio/dist/，可直接部署到任意静态托管或 GitHub Pages
```

> 🌐 **一键部署在线免下载试玩（GitHub Pages）**：本仓库已内置 [`.github/workflows/deploy-pages.yml`](./.github/workflows/deploy-pages.yml)。在仓库 `Settings → Pages → Build and deployment → Source` 选择 **`GitHub Actions`** 后，即可自动部署 HTTPS 在线演示页，观众点开链接即可直接体验面捕！

---

## 🧩 90 层分件结构概览

| 解剖板块 | 代表图层 | 技术特性 |
| :--- | :--- | :--- |
| **躯干与下装** | 内搭卫衣躯干、双腿底模、不对称 Mi/MiMo 长筒袜、运动鞋 | 下盘落地锚定 + 胸腔自然呼吸扩张 |
| **机能外套与四肢** | 外套左右摆、百褶裙、抽绳、兜帽内衬与补绘后领、大小臂袖口 + **4 套替换手势臂** | 统一肩→肘→腕 FK，手势切换零穿模 |
| **双马尾与后发** | 左右双马尾主束 + 后影体积层、补绘齐颈短后发、发冠基底、双蝴蝶结 | `18×34` 高密网格 + 4 骨骼旋转脊柱物理 |
| **前发与头饰** | 中分/左右碎发刘海、双侧鬓角、双机能兔耳、交叉发卡、头顶呆毛 | 独立弹簧链 + 透眉渲染支持 |
| **颈部与脸模** | 补绘颈部底模 + 动态投影、无五官干净脸模、鼻影、害羞腮红 | `16×36` 高密颈部 Hermite 连续桥接不断层 |
| **眼口型与玩偶** | 9 层果冻眼（眼白/虹膜/主副高光/星星眼/上下睫毛/闭眼睑）+ 15 层 AIUEO 口型 + 独立米兔玩偶 | 硬件 Stencil 遮罩 + 实时元音唇形同步 |

---

## 📌 制作说明与后续可拓展空间

- **单图衍生说明**：本项目展示的全部 90 层拆件、AIUEO 口型、表情微层及 5 套手势动作，均基于**同一张 AI 生成立绘**经 Nano Banana 3 透明分件补绘衍生完成。
- **实测制作开销**：拆件与反复精修共生成约 41 张 1K 原生透明 RGBA 母图（估算约 ¥20–¥35 / \$3–\$5）；WebGL2 驱动与本地面捕框架完全开源免费（¥0）。
- **受时间所限，本期暂未展开的进阶方向**（欢迎 Fork / PR 一起玩）：
  - [ ] 更多弯眼 / 眯眼 / Wink 专属闭眼立绘精修分件
  - [ ] 大角度转头时的面部侧脸几何立体变化
  - [ ] 更细腻的半开合与情绪混合连贯过渡嘴型（VBridger 风格）
  - [ ] 多套服装与配饰一键切换

---

## 🔒 安全与隐私说明

- **零外部联网**：WebGL2 渲染器与 MediaPipe Face Landmarker 均 100% 加载本地静态文件，无任何第三方统计、埋点或远程 API 请求。
- **零密钥 / 零隐私残留**：本仓库不包含任何 API Key、云端凭证或开发者本地路径信息。
- **本地面捕隐私**：开启摄像头或麦克风时，全部特征点识别与声学频谱分析均在本地浏览器内存中实时完成，关闭网页即彻底释放设备权限。

---

## 🙏 开源致谢与许可协议

- 特别感谢开源大佬 **[Misakago / langcore-live2d-studio](https://github.com/Misakago/langcore-live2d-studio)** 提供的零 SDK WebGL2 Live2D 框架与技术思路！
- 其他第三方开源组件详见 [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)。
- **代码许可**：`studio/src/` 及工程配置脚本采用 [MIT License](./LICENSE)。
- **美术资产许可**：`psd/` 与 `studio/public/model/parts/` 中的 AI 生成同人二创资产采用 [CC BY-NC-SA 4.0（非商用学习演示）](./ASSETS_LICENSE.md)，**严禁任何商业用途**。本项目为个人技术实验演示，与小米集团官方无任何隶属关系。
