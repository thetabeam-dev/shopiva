/**
 * Compatibility facade kept so existing controllers keep the same import/API.
 * New uploads go to Cloudflare R2 via media/storage.ts.
 */
import { randomUUID } from "crypto";
import { deleteMediaUrl, uploadMediaFile } from "../media/storage.js";

export default class Cloudinary {
  static deleteFolder = async (payload: { product_id: string; type: string }) => {
    void payload;
    return true;
  };

  static deleteAsset = async (payload: { url: string; type: string }) => {
    const { url, type } = payload;
    const kind = type === "video" ? "video" : "image";
    await deleteMediaUrl(url, kind);
    return true;
  };

  static uploadAsset = async (payload: { file: Express.Multer.File; productId: string }) => {
    const { file, productId } = payload;
    if (!file) throw new Error("No file uploaded");
    const MAX_FILE_SIZE = 15 * 1024 * 1024;
    if (file.size > MAX_FILE_SIZE) {
      throw new Error("File size exceeds 15MB limit");
    }
    const folder = productId ? productId.trim() : `uploads/${randomUUID()}`;
    const data = await uploadMediaFile({
      buffer: file.buffer,
      mime: file.mimetype || "application/octet-stream",
      folder,
      originalName: file.originalname,
    });
    return {
      success: true,
      message: "File uploaded successfully",
      data,
    };
  };

  static getFolder = async (_payload: { folderId: string }) => {
    return [];
  };
}
