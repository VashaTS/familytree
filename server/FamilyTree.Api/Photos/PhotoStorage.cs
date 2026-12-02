using FamilyTree.Api.Data;
using SkiaSharp;

namespace FamilyTree.Api.Photos;

public enum PhotoSize
{
    Thumb,
    Large,
    Full,
}

/// <summary>The file is not an image we can read, or is too large to decode safely.</summary>
public sealed class InvalidImageException(string message) : Exception(message);

/// <summary>Stores photo files on disk and serves resized, cached copies.</summary>
public sealed class PhotoStorage
{
    public const long MaxUploadBytes = 30 * 1024 * 1024;
    private const int MaxStoredDimension = 3000;
    // A small file can claim huge dimensions; refuse to decode anything bigger than this.
    private const long MaxSourcePixels = 80_000_000;

    private static readonly SKSamplingOptions Sampling = new(SKFilterMode.Linear, SKMipmapMode.Linear);

    private readonly string _root;
    private readonly string _cache;
    private readonly ILogger<PhotoStorage> _log;

    public PhotoStorage(IConfiguration config, ILogger<PhotoStorage> log)
    {
        _log = log;
        _root = Path.Combine(DataPaths.DataDir(config), "photos");
        _cache = Path.Combine(_root, "cache");
        Directory.CreateDirectory(_cache);
    }

    public string PathFor(Photo photo) => Path.Combine(_root, Path.GetFileName(photo.FileName));

    /// <param name="SourceWidth">Width of the file as given, before rotation and resizing.</param>
    public record StoredImage(string FileName, int Width, int Height, int SourceWidth);

    /// <summary>
    /// Re-encodes an upload as JPEG: fixes rotation, caps the size, and drops all metadata
    /// (camera EXIF often contains GPS coordinates; Skia's encoder writes none).
    /// </summary>
    public async Task<StoredImage> SaveUploadAsync(Stream input, CancellationToken ct = default)
    {
        using var buffer = new MemoryStream();
        await input.CopyToAsync(buffer, ct);
        buffer.Position = 0;

        using var bitmap = Decode(buffer, out var sourceWidth);
        var (width, height) = FitWithin(bitmap.Width, bitmap.Height, MaxStoredDimension);
        using var resized = width == bitmap.Width ? null : Resize(bitmap, width, height);
        var final = resized ?? bitmap;

        var name = $"{Guid.NewGuid():N}.jpg";
        await WriteJpegAsync(final, Path.Combine(_root, name), 88, ct);
        return new StoredImage(name, final.Width, final.Height, sourceWidth);
    }

    /// <summary>Copies an existing file (used by the importer) through the same clean-up as uploads.</summary>
    public async Task<StoredImage> ImportFileAsync(string sourcePath, CancellationToken ct = default)
    {
        await using var input = File.OpenRead(sourcePath);
        return await SaveUploadAsync(input, ct);
    }

    /// <summary>Returns a file path for the requested size, creating and caching it if needed.</summary>
    public async Task<string?> GetFileAsync(Photo photo, PhotoSize size, CancellationToken ct = default)
    {
        var original = PathFor(photo);
        if (!File.Exists(original)) return null;

        var maxWidth = size switch { PhotoSize.Thumb => 400, PhotoSize.Large => 1600, _ => 0 };
        if (maxWidth == 0 || photo.Width <= maxWidth) return original;

        var cached = Path.Combine(_cache, $"{photo.Id}_{size.ToString().ToLowerInvariant()}.jpg");
        if (File.Exists(cached)) return cached;

        try
        {
            await using var input = File.OpenRead(original);
            using var bitmap = Decode(input, out _);
            var height = (int)Math.Round((double)bitmap.Height * maxWidth / bitmap.Width);
            using var resized = Resize(bitmap, maxWidth, Math.Max(1, height));
            var tmp = cached + "." + Guid.NewGuid().ToString("N")[..8] + ".tmp";
            await WriteJpegAsync(resized, tmp, 82, ct);
            File.Move(tmp, cached, overwrite: true);
            return cached;
        }
        catch (Exception e) when (e is IOException or InvalidImageException)
        {
            _log.LogWarning(e, "Could not resize photo {Id}", photo.Id);
            return original;
        }
    }

    public void Delete(Photo photo)
    {
        TryDelete(PathFor(photo));
        foreach (var size in Enum.GetNames<PhotoSize>())
        {
            TryDelete(Path.Combine(_cache, $"{photo.Id}_{size.ToLowerInvariant()}.jpg"));
        }
    }

    private void TryDelete(string path)
    {
        try
        {
            if (File.Exists(path)) File.Delete(path);
        }
        catch (IOException e)
        {
            _log.LogWarning(e, "Could not delete {Path}", path);
        }
    }

    internal static (int Width, int Height) FitWithin(int width, int height, int max)
    {
        if (width <= max && height <= max) return (width, height);
        var scale = Math.Min((double)max / width, (double)max / height);
        return (Math.Max(1, (int)Math.Round(width * scale)), Math.Max(1, (int)Math.Round(height * scale)));
    }

    /// <summary>Decodes the first frame upright (EXIF orientation applied) onto an opaque white background.</summary>
    private static SKBitmap Decode(Stream input, out int sourceWidth)
    {
        using var codec = SKCodec.Create(input) ?? throw new InvalidImageException("Not a supported image.");
        var info = codec.Info;
        sourceWidth = info.Width;
        if (info.Width <= 0 || info.Height <= 0 || (long)info.Width * info.Height > MaxSourcePixels)
            throw new InvalidImageException("The image dimensions are too large.");

        using var raw = new SKBitmap(new SKImageInfo(info.Width, info.Height, SKColorType.Rgba8888, SKAlphaType.Premul));
        var result = codec.GetPixels(raw.Info, raw.GetPixels());
        if (result is not (SKCodecResult.Success or SKCodecResult.IncompleteInput))
            throw new InvalidImageException($"Could not decode the image ({result}).");

        return Upright(raw, codec.EncodedOrigin);
    }

    private static SKBitmap Upright(SKBitmap src, SKEncodedOrigin origin)
    {
        var swap = origin is SKEncodedOrigin.LeftTop or SKEncodedOrigin.RightTop
            or SKEncodedOrigin.RightBottom or SKEncodedOrigin.LeftBottom;
        int w = swap ? src.Height : src.Width, h = swap ? src.Width : src.Height;

        var dst = new SKBitmap(new SKImageInfo(w, h, SKColorType.Rgba8888, SKAlphaType.Premul));
        using var canvas = new SKCanvas(dst);
        canvas.Clear(SKColors.White);
        var matrix = origin switch
        {
            SKEncodedOrigin.TopRight => new SKMatrix(-1, 0, w, 0, 1, 0, 0, 0, 1),     // mirror horizontally
            SKEncodedOrigin.BottomRight => new SKMatrix(-1, 0, w, 0, -1, h, 0, 0, 1), // rotate 180
            SKEncodedOrigin.BottomLeft => new SKMatrix(1, 0, 0, 0, -1, h, 0, 0, 1),   // mirror vertically
            SKEncodedOrigin.LeftTop => new SKMatrix(0, 1, 0, 1, 0, 0, 0, 0, 1),       // transpose
            SKEncodedOrigin.RightTop => new SKMatrix(0, -1, w, 1, 0, 0, 0, 0, 1),     // rotate 90 clockwise
            SKEncodedOrigin.RightBottom => new SKMatrix(0, -1, w, -1, 0, h, 0, 0, 1), // transverse
            SKEncodedOrigin.LeftBottom => new SKMatrix(0, 1, 0, -1, 0, h, 0, 0, 1),   // rotate 90 counter-clockwise
            _ => SKMatrix.Identity,
        };
        canvas.SetMatrix(matrix);
        using (var image = SKImage.FromBitmap(src)) canvas.DrawImage(image, 0, 0, Sampling);
        canvas.Flush();
        return dst;
    }

    private static SKBitmap Resize(SKBitmap src, int width, int height)
    {
        using var image = SKImage.FromBitmap(src);
        var dst = new SKBitmap(new SKImageInfo(width, height, SKColorType.Rgba8888, SKAlphaType.Premul));
        using var canvas = new SKCanvas(dst);
        canvas.DrawImage(image, new SKRect(0, 0, width, height), Sampling);
        canvas.Flush();
        return dst;
    }

    private static async Task WriteJpegAsync(SKBitmap bitmap, string path, int quality, CancellationToken ct)
    {
        using var image = SKImage.FromBitmap(bitmap);
        using var data = image.Encode(SKEncodedImageFormat.Jpeg, quality)
            ?? throw new InvalidImageException("Could not encode the image.");
        await using var file = File.Create(path);
        await data.AsStream().CopyToAsync(file, ct);
    }
}

public static class DataPaths
{
    /// <summary>Folder for the database and photos; "Storage:DataDir" in configuration, default ./storage.</summary>
    public static string DataDir(IConfiguration config)
    {
        var dir = Path.GetFullPath(config["Storage:DataDir"] ?? "storage");
        Directory.CreateDirectory(dir);
        return dir;
    }
}
