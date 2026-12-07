# 摄像头手势魔法

想试试用手势控制 3D 场景，可以从城中央的高楼开始。在镜头前把手横着一挥，楼身会沿切口滑开；再用食指逆时针画圈，看刚才倒下的一截退回原位。

[打开城市试玩](https://tully-l.github.io/gesture-magic/)。选「开启摄像头」后允许浏览器访问摄像头，就可以用手施法。也可以选「鼠标演示模式」，把光标移到主楼上，按 `1` 斩切、按 `4` 倒流。要在本地玩，在仓库根目录运行 `python3 -m http.server 8000`，再打开 `http://localhost:8000/`。

下面四张图截自键盘演示模式，左上角显示当前法术。也可以看连续动作的 [15 秒演示视频](docs/demo.mp4)。

| 空间斩 | 烈焰冲击 |
| --- | --- |
| ![空间斩](docs/shots/1-cut.png) | ![烈焰冲击](docs/shots/2-fire.png) |
| **黑洞吞噬** | **时间倒流** |
| ![黑洞吞噬](docs/shots/3-blackhole.png) | ![时间倒流](docs/shots/4-rewind.png) |

## 手势对照表

| 手势 | 法术 | 效果 | 键盘模拟 |
| --- | --- | --- | --- |
| 手掌快速横挥 | 空间斩 | 沿挥动轨迹的平面把主楼切成两半，上半截顺着切口滑落倾倒，切口发光、迸出火花 | 1（或按住鼠标拖一条线） |
| 张开五指朝镜头推 | 烈焰冲击 | 从手的位置喷出粒子火焰并照亮四周，主楼表面逐渐烧黑 | 2（火焰从鼠标位置喷出） |
| 握拳 / 捏合 | 黑洞吞噬 | 召唤带吸积盘和引力透镜扭曲的黑洞，汽车、路灯、树木被卷进去 | 3（黑洞出现在鼠标位置） |
| 食指逆时针画圈 | 时间倒流 | 所有物体倒放回原样，画面带色差、去饱和和残影 | 4 |
| - | 重置 | 恢复整座城市 | R |

左上角显示当前识别到的手势、法术、帧率和画质档位；右下角小窗显示摄像头画面，屏幕上叠加发光的手部骨架。

## 原理

浏览器调用 Google 的 AI 手部追踪模型（MediaPipe HandLandmarker），每一帧都能从摄像头画面里找出手上的 21 个关键点（手腕、每根手指的每个关节）。程序再根据这些点判断手势：四根手指都伸直算「张开」，都弯下算「握拳」，只有食指伸直算「指向」；再结合手在几百毫秒里移动了多远、指尖画过的角度加起来有没有接近一整圈，就能认出「横挥」和「画圈」。手在屏幕上的位置会换算成 3D 场景里的一条射线，决定火焰从哪喷、黑洞出现在哪、刀从哪切。画面用 Three.js 渲染，加了泛光和色调映射。所有识别都在本机浏览器里完成，摄像头画面不上传。

帧率低于 40 时会自动降画质（降分辨率、关阴影、降低泛光精度）。

## 本地运行

```bash
git clone https://github.com/Tully-L/gesture-magic.git
cd gesture-magic
python3 -m http.server 8000
# 浏览器打开 http://localhost:8000
```

纯静态页面，不需要安装依赖。Three.js 和 MediaPipe 走 jsdelivr CDN，模型文件走 Google 存储，首次打开需要联网。摄像头只能在 https 或 localhost 下使用。

## 素材来源与授权

| 素材 | 作者 / 来源 | 用在哪 | 授权 |
| --- | --- | --- | --- |
| City Kit Commercial 2.1 | Kenney，https://kenney.nl/assets/city-kit-commercial | 主楼、街区建筑、摩天楼、远景天际线 | CC0 |
| City Kit Roads | Kenney，https://kenney.nl/assets/city-kit-roads | 道路、路口、广场地砖、路灯 | CC0 |
| Car Kit | Kenney，https://kenney.nl/assets/car-kit | 街上的车流 | CC0 |
| City Kit Suburban | Kenney，https://kenney.nl/assets/city-kit-suburban | 广场上的树 | CC0 |
| HDRI「The Sky is On Fire」1K | Poly Haven，https://polyhaven.com/a/the_sky_is_on_fire | 黄昏天空和环境光 | CC0 |
| Three.js r170 | https://threejs.org | 3D 渲染、后处理 | MIT |
| MediaPipe Tasks Vision | Google，https://github.com/google-ai-edge/mediapipe | 手部关键点识别 | Apache-2.0 |

各素材包的原始授权文件保留在 `assets/*/License.txt`。CC0 不要求署名，这里仍然注明出处，感谢 Kenney 和 Poly Haven。
