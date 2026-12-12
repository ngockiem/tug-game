import os
import numpy as np
from PIL import Image
from scipy.ndimage import binary_erosion


def remove_white_bg(input_path, white_threshold=240, erode_iter=1):
    """Tách nền trắng cho các sheet unit và VFX."""
    img = Image.open(input_path).convert("RGBA")
    data = np.array(img)
    r, g, b = data[:, :, 0], data[:, :, 1], data[:, :, 2]
    fg_mask = ~((r > white_threshold) & (g > white_threshold) & (b > white_threshold))
    if erode_iter > 0:
        fg_mask = binary_erosion(fg_mask, iterations=erode_iter)
    data[:, :, 3] = np.where(fg_mask, 255, 0)
    return Image.fromarray(data, "RGBA"), fg_mask


def remove_cell_bg_auto(cell_img: Image.Image, tolerance: float = 28.0, soft_edge: float = 12.0) -> Image.Image:
    """
    Tự lấy màu nền ở 4 góc ô lưới (hoạt động tốt cho cả nền xám #808080 lẫn nền trắng)
    và làm mượt rìa để tránh viền xám/trắng quanh công trình.
    """
    rgba = np.array(cell_img.convert("RGBA"), dtype=np.float32)
    h, w, _ = rgba.shape
    patch = max(4, min(h, w) // 25)

    corners = np.concatenate(
        [
            rgba[:patch, :patch, :3].reshape(-1, 3),
            rgba[:patch, w - patch :, :3].reshape(-1, 3),
            rgba[h - patch :, :patch, :3].reshape(-1, 3),
            rgba[h - patch :, w - patch :, :3].reshape(-1, 3),
        ],
        axis=0,
    )
    bg_color = np.median(corners, axis=0)
    dist = np.linalg.norm(rgba[:, :, :3] - bg_color, axis=2)

    factor = np.clip((dist - tolerance) / max(1.0, soft_edge), 0.0, 1.0)
    rgba[:, :, 3] = rgba[:, :, 3] * factor
    return Image.fromarray(np.clip(rgba, 0, 255).astype(np.uint8), "RGBA")


def slice_grid_3x4(input_path, output_dir, row_names, white_threshold=240, erode_iter=1):
    if not os.path.exists(input_path):
        print(f"⚠️ Bỏ qua (chưa có): {input_path}")
        return
    os.makedirs(output_dir, exist_ok=True)
    clean_img, _ = remove_white_bg(input_path, white_threshold, erode_iter)
    cell_w, cell_h = clean_img.width // 4, clean_img.height // 3

    for r_idx in range(3):
        for c_idx in range(4):
            cell = clean_img.crop(
                (c_idx * cell_w, r_idx * cell_h, (c_idx + 1) * cell_w, (r_idx + 1) * cell_h)
            )
            bbox = cell.getbbox()
            if bbox:
                out_path = os.path.join(output_dir, f"{row_names[r_idx][c_idx]}.png")
                cell.crop(bbox).save(out_path)
    print(f"✅ Đã cắt lưới 3x4 vào: {output_dir}")


def slice_buildings_grid_3x2(input_path, output_dir, names, tolerance=28.0, pad=6):
    """
    Cắt sheet công trình bố cục 3 cột x 2 hàng (6 công trình/ảnh),
    tự nhận diện màu nền (trắng hoặc xám #808080) và xuất ra <name>.png.
    """
    if not os.path.exists(input_path):
        print(f"⚠️ Bỏ qua (chưa có): {input_path}")
        return
    os.makedirs(output_dir, exist_ok=True)
    sheet = Image.open(input_path).convert("RGBA")

    rows, cols = 2, 3
    cell_w = sheet.width // cols
    cell_h = sheet.height // rows

    for idx, name in enumerate(names):
        r_idx = idx // cols
        c_idx = idx % cols

        x0 = c_idx * cell_w
        y0 = r_idx * cell_h
        x1 = sheet.width if c_idx == cols - 1 else (c_idx + 1) * cell_w
        y1 = sheet.height if r_idx == rows - 1 else (r_idx + 1) * cell_h

        cell = sheet.crop((x0, y0, x1, y1))
        clean_cell = remove_cell_bg_auto(cell, tolerance=tolerance)
        bbox = clean_cell.getbbox()
        if bbox:
            cx0 = max(0, bbox[0] - pad)
            cy0 = max(0, bbox[1] - pad)
            cx1 = min(clean_cell.width, bbox[2] + pad)
            cy1 = min(clean_cell.height, bbox[3] + pad)
            out_path = os.path.join(output_dir, f"{name}.png")
            clean_cell.crop((cx0, cy0, cx1, cy1)).save(out_path)
            print(f"  -> {name}.png ({cx1 - cx0}x{cy1 - cy0})")

    print(f"✅ Đã cắt xong {os.path.basename(input_path)} vào: {output_dir}")


if __name__ == "__main__":
    BASE = os.path.dirname(os.path.abspath(__file__))

    # 1. Cắt 11 đơn vị lính Loài Người (lưới 3x4)
    unit_frames = [
        ["walk_0", "walk_1", "walk_2", "walk_3"],
        ["attack_0", "attack_1", "attack_2", "attack_3"],
        ["skill_0", "skill_1", "taunt_0", "death_0"],
    ]
    human_raw_dir = os.path.join(BASE, "raw_sheets", "human")
    human_units = [
        "footman",
        "archer",
        "knight",
        "rifleman",
        "priest",
        "master_priest",
        "cannon",
        "cavalry",
        "vanguard_cavalry",
        "brawler",
        "champion_brawler",
        "assassin",
        "master_assassin",
        "spearman",
        "hero_spearman",
    ]
    for entry in sorted(os.listdir(human_raw_dir)):
        if entry == "buildings":
            continue
        if entry not in human_units and (
            os.path.exists(os.path.join(human_raw_dir, entry, "actions.png"))
            or os.path.exists(os.path.join(human_raw_dir, entry, "action.png"))
        ):
            human_units.append(entry)

    for unit in human_units:
        actions_path = os.path.join(human_raw_dir, unit, "actions.png")
        if not os.path.exists(actions_path):
            alt_path = os.path.join(human_raw_dir, unit, "action.png")
            if os.path.exists(alt_path):
                actions_path = alt_path
        slice_grid_3x4(
            actions_path,
            os.path.abspath(os.path.join(BASE, "..", "public", "assets", "factions", "human", "units", unit)),
            unit_frames,
        )

    # 2. Cắt Đạn tầm xa & Hiệu ứng cháy nổ (không erode để giữ tia sáng/khói)
    vfx_frames = [
        ["proj_arrow", "proj_magic_arrow", "proj_holy", "proj_cannonball"],
        ["fx_holy_0", "fx_holy_1", "fx_holy_2", "fx_holy_3"],
        ["fx_explosion_0", "fx_explosion_1", "fx_explosion_2", "fx_explosion_3"],
    ]
    slice_grid_3x4(
        os.path.join(BASE, "raw_sheets", "effects", "vfx.png"),
        os.path.abspath(os.path.join(BASE, "..", "public", "assets", "effects")),
        vfx_frames,
        erode_iter=0,
    )

    # 3. Cắt 18 công trình Loài Người từ 3 ảnh lưới 3x2 (Lv1, Lv2 & bộ công trình mới)
    b_raw = os.path.join(BASE, "raw_sheets", "human", "buildings")
    b_out = os.path.abspath(os.path.join(BASE, "..", "public", "assets", "factions", "human", "buildings"))

    slice_buildings_grid_3x2(
        os.path.join(b_raw, "human_buildings_lv1.png"),
        b_out,
        ["castle", "tower", "barracks", "archery", "sanctuary", "workshop"],
    )
    slice_buildings_grid_3x2(
        os.path.join(b_raw, "human_buildings_lv2.png"),
        b_out,
        ["castle_lv2", "tower_lv2", "barracks_lv2", "archery_lv2", "stables", "arena"],
    )
    slice_buildings_grid_3x2(
        os.path.join(b_raw, "buildings_3x2.png"),
        b_out,
        [
            "castle_lv3",
            "assassin_guild",
            "assassin_guild_lv2",
            "outpost",
            "tower_lv3",
            "mythic_hall",
        ],
    )