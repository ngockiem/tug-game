import os
import glob
import numpy as np
from PIL import Image
from scipy.ndimage import label, binary_erosion

def find_image_file(folder, base_name):
    """Tự động tìm file ảnh với các đuôi phổ biến (.png, .jpg, .jpeg, .webp)"""
    for ext in ["png", "jpg", "jpeg", "webp"]:
        candidate = os.path.join(folder, f"{base_name}.{ext}")
        if os.path.exists(candidate):
            return candidate
    return None

def extract_row_sprites(input_path, output_dir, name_list, white_threshold=240, padding=4):
    if not input_path or not os.path.exists(input_path):
        return False

    os.makedirs(output_dir, exist_ok=True)
    img = Image.open(input_path).convert("RGBA")
    data = np.array(img)
    r, g, b = data[:, :, 0], data[:, :, 1], data[:, :, 2]

    # Xóa nền trắng & khử viền 1px xung quanh nhân vật
    fg_mask = ~((r > white_threshold) & (g > white_threshold) & (b > white_threshold))
    fg_mask_clean = binary_erosion(fg_mask, iterations=1)
    data[:, :, 3] = np.where(fg_mask_clean, 255, 0)
    clean_img = Image.fromarray(data, "RGBA")

    # Tìm các vùng nhân vật tách biệt
    labeled_array, num_features = label(fg_mask_clean)
    boxes = []
    for i in range(1, num_features + 1):
        ys, xs = np.where(labeled_array == i)
        if len(xs) == 0 or (xs.max() - xs.min() < 40) or (ys.max() - ys.min() < 40):
            continue
        boxes.append((
            max(0, xs.min() - padding),
            max(0, ys.min() - padding),
            min(img.width, xs.max() + padding),
            min(img.height, ys.max() + padding)
        ))

    # Sắp xếp chuẩn từ trái qua phải theo tọa độ X
    boxes.sort(key=lambda b: b[0])

    for idx, box in enumerate(boxes):
        filename = name_list[idx] if idx < len(name_list) else f"extra_{idx}"
        out_path = os.path.join(output_dir, f"{filename}.png")
        clean_img.crop(box).save(out_path)
        print(f"✅ Đã xuất: {out_path}")
    return True

if __name__ == "__main__":
    # Lấy chính xác thư mục đang chứa file game-img.py
    CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
    OUT_DIR = os.path.abspath(os.path.join(CURRENT_DIR, "../../../../public/assets/factions/human/units/footman"))

    tasks = [
        ("turn", [f"idle_{i}" for i in range(5)]),
        ("walk", [f"walk_{i}" for i in range(4)]),
        ("attack", [f"attack_{i}" for i in range(4)]),
        ("special", ["defend_0", "taunt_0", "taunt_1", "death_0"]),
    ]

    found_any = False
    for base_name, names in tasks:
        img_path = find_image_file(CURRENT_DIR, base_name)
        if img_path:
            found_any = True
            print(f"\n🔄 Đang xử lý: {os.path.basename(img_path)}...")
            extract_row_sprites(img_path, OUT_DIR, names)
        else:
            print(f"⚠️ Không tìm thấy ảnh: {base_name}.png (hoặc .jpg/.webp)")

    if not found_any:
        existing_files = [f for f in os.listdir(CURRENT_DIR) if f.lower().endswith((".png", ".jpg", ".jpeg", ".webp"))]
        print("\n📂 Các file ảnh đang có trong thư mục này:")
        if existing_files:
            for f in existing_files:
                print(f"   - {f}")
            print("👉 Hãy đổi tên 4 file ảnh trên thành: turn, walk, attack, special rồi chạy lại!")
        else:
            print("   (Thư mục đang trống! Bạn hãy chép 4 ảnh đã tải về vào thư mục này trước nhé.)")