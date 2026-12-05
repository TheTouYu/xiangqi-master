package android.content.res;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;

/** 桌面对拍用的最小 AssetManager 替身：把 assets 根目录映射到本机文件系统。 */
public class AssetManager {
    public static File root;

    public InputStream open(String fileName) throws IOException {
        File target = new File(root, fileName);
        if (!target.isFile()) throw new FileNotFoundException(fileName);
        return new FileInputStream(target);
    }
}
