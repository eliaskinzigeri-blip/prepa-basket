# Extrait les images du revoir de 16 h 42 (7 tirs), sans la ligne dessinée par l'app. usage : python holdout_prep.py <dossier de sortie>
import os, subprocess, sys, numpy as np, cv2
import imageio_ffmpeg
FF = imageio_ffmpeg.get_ffmpeg_exe()
F = os.path.expanduser("~/.claude/uploads/a1a0aff8-6112-4f04-87de-b5706b5b943f/66a573d1-ScreenRecording_11-05-2026_16-42-04_1.mp4")
W, H = 640, 296
FS = W * H * 3
out = open(os.path.join(sys.argv[1], "h.rgba"), "wb")
p = subprocess.Popen([FF, "-v", "error", "-t", "64", "-i", F, "-vf", f"fps=30,scale={W}:{H}", "-pix_fmt", "bgr24", "-f", "rawvideo", "-"], stdout=subprocess.PIPE)
frames, bg, seen = [], None, 0
while True:
    b = p.stdout.read(FS)
    if len(b) < FS:
        break
    f = np.frombuffer(b, np.uint8).reshape(H, W, 3).copy()
    if seen % 15 == 0:
        frames.append(f.copy())
        if len(frames) > 41:
            frames.pop(0)
        if len(frames) >= 5:
            bg = np.median(np.stack(frames[::2]), axis=0).astype(np.uint8)
    hsv = cv2.cvtColor(f, cv2.COLOR_BGR2HSV)
    h, s = hsv[..., 0].astype(int) * 2, hsv[..., 1]
    m = (((h > 145) & (h < 170)) | ((h > 340) & (h < 358))) & (s > 90)
    m = cv2.dilate(m.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    if bg is not None:
        f[m] = bg[m]
    out.write(cv2.cvtColor(f, cv2.COLOR_BGR2RGBA).tobytes())
    seen += 1
print(seen)
