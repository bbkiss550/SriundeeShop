package com.sriundee.preorder.service;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.net.SocketTimeoutException;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import javax.imageio.ImageIO;
import org.apache.hc.client5.http.DnsResolver;
import org.apache.hc.client5.http.classic.methods.HttpGet;
import org.apache.hc.client5.http.config.ConnectionConfig;
import org.apache.hc.client5.http.config.RequestConfig;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.core5.util.Timeout;
import org.springframework.stereotype.Service;
import com.sriundee.preorder.service.LocalProductImageReader.ImageReadException;

/** Download a public image for crop preview. This service neither calls AI nor saves shop data. */
@Service
public class ProductImageLinkService {
    public record Download(byte[] bytes, String contentType) {}
    record Hop(int status, String location, byte[] bytes) {}
    @FunctionalInterface interface Resolver { InetAddress[] resolve(String host) throws UnknownHostException; }
    @FunctionalInterface interface Fetcher { Hop get(URI uri, InetAddress[] addresses, long deadline) throws IOException; }
    private final Resolver resolver;
    private final Fetcher fetcher;

    public ProductImageLinkService() { this(InetAddress::getAllByName, ProductImageLinkService::fetch); }
    ProductImageLinkService(Resolver resolver, Fetcher fetcher) { this.resolver = resolver; this.fetcher = fetcher; }

    public Download download(String link) {
        URI uri = validateUri(link);
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(20);
        try {
            for (int redirects = 0; redirects <= 3; redirects++) {
                checkDeadline(deadline);
                InetAddress[] addresses = resolver.resolve(uri.getHost());
                if (addresses.length == 0) throw new UnknownHostException();
                for (InetAddress address : addresses) {
                    if (!publicAddress(address)) throw new ImageReadException(400, "กรุณาใช้ลิงก์ภาพสาธารณะ ไม่รองรับที่อยู่ภายในเครื่องหรือเครือข่ายภายใน");
                }
                Hop reply = fetcher.get(uri, addresses, deadline);
                checkDeadline(deadline);
                if (reply.status() == 200) return inspect(reply.bytes());
                if (reply.status() == 301 || reply.status() == 302 || reply.status() == 303 || reply.status() == 307 || reply.status() == 308) {
                    if (redirects == 3 || reply.location() == null) throw new ImageReadException(422, "ลิงก์เปลี่ยนเส้นทางหลายครั้ง กรุณาใช้ลิงก์ภาพโดยตรง");
                    uri = validateUri(uri.resolve(reply.location()).toString());
                    continue;
                }
                throw new ImageReadException(422, "ดาวน์โหลดภาพไม่ได้ กรุณาใช้ลิงก์ภาพสาธารณะที่เปิดได้โดยไม่ต้องเข้าสู่ระบบ");
            }
            throw new ImageReadException(422, "โหลดภาพจากลิงก์ไม่ได้");
        } catch (ImageReadException error) { throw error; }
        catch (SocketTimeoutException error) { throw new ImageReadException(504, "โหลดภาพนานเกินกำหนด กรุณาลองใหม่หรือเลือกไฟล์แทน"); }
        catch (IOException | IllegalArgumentException error) { throw new ImageReadException(422, "โหลดภาพจากลิงก์ไม่ได้ กรุณาตรวจลิงก์ภาพโดยตรงหรือลองเลือกไฟล์แทน"); }
    }

    static URI validateUri(String link) {
        if (link == null || link.isBlank() || link.length() > 4096) throw new ImageReadException(400, "กรุณาระบุลิงก์ภาพ HTTP หรือ HTTPS ที่ถูกต้อง");
        try {
            URI uri = URI.create(link.strip()).parseServerAuthority();
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
            if ((!scheme.equals("http") && !scheme.equals("https")) || uri.getHost() == null || uri.getUserInfo() != null
                    || (uri.getPort() != -1 && uri.getPort() != (scheme.equals("https") ? 443 : 80))) throw new IllegalArgumentException();
            return uri;
        } catch (Exception error) { throw new ImageReadException(400, "กรุณาใช้ลิงก์ภาพ HTTP หรือ HTTPS โดยไม่ใส่ชื่อผู้ใช้ รหัสผ่าน หรือพอร์ตพิเศษ"); }
    }

    static boolean publicAddress(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
                || address.isSiteLocalAddress() || address.isMulticastAddress()) return false;
        byte[] bytes = address.getAddress();
        int a = bytes[0] & 255, b = bytes[1] & 255;
        if (bytes.length == 4) {
            int c = bytes[2] & 255;
            return a != 0 && a != 10 && a != 127 && a < 224 && !(a == 100 && b >= 64 && b <= 127)
                    && !(a == 169 && b == 254) && !(a == 172 && b >= 16 && b <= 31)
                    && !(a == 192 && (b == 168 || b == 0 && (c == 0 || c == 2)))
                    && !(a == 198 && (b == 18 || b == 19 || b == 51 && c == 100)) && !(a == 203 && b == 0 && c == 113);
        }
        // Global IPv6 only; exclude documentation and transition ranges that can embed private IPv4.
        return (a & 0xe0) == 0x20 && !(a == 0x20 && b == 0x02)
                && !(a == 0x20 && b == 0x01 && ((bytes[2] == 0 && bytes[3] == 0) || ((bytes[2] & 255) == 0x0d && (bytes[3] & 255) == 0xb8)));
    }

    private static Hop fetch(URI uri, InetAddress[] addresses, long deadline) throws IOException {
        // Pin the connection to the addresses already checked, including on each redirect. Never resolve a second time.
        DnsResolver pinned = new DnsResolver() {
            @Override public InetAddress[] resolve(String host) throws UnknownHostException {
                if (!host.equalsIgnoreCase(uri.getHost())) throw new UnknownHostException();
                return addresses.clone();
            }
            @Override public String resolveCanonicalHostname(String host) throws UnknownHostException {
                if (!host.equalsIgnoreCase(uri.getHost())) throw new UnknownHostException();
                return host;
            }
        };
        var manager = PoolingHttpClientConnectionManagerBuilder.create().setDnsResolver(pinned)
                .setDefaultConnectionConfig(ConnectionConfig.custom().setConnectTimeout(Timeout.ofSeconds(8)).setSocketTimeout(Timeout.ofSeconds(8)).build()).build();
        try (var client = HttpClients.custom().setConnectionManager(manager).disableRedirectHandling().disableAutomaticRetries()
                .disableCookieManagement().disableContentCompression()
                .setDefaultRequestConfig(RequestConfig.custom().setResponseTimeout(Timeout.ofSeconds(8)).setConnectionRequestTimeout(Timeout.ofSeconds(2)).build()).build()) {
            var request = new HttpGet(uri);
            request.setHeader("Accept", "image/png,image/jpeg");
            request.setHeader("Accept-Encoding", "identity");
            request.setHeader("User-Agent", "SriundeeShop-ImagePreview/1.0");
            try (var response = client.executeOpen(null, request, null)) {
                var location = response.getFirstHeader("Location");
                if (response.getCode() != 200) return new Hop(response.getCode(), location == null ? null : location.getValue(), null);
                var entity = response.getEntity();
                if (entity == null) throw new ImageReadException(422, "ลิงก์นี้ไม่มีภาพ");
                if (entity.getContentLength() > LocalProductImageReader.MAX_IMAGE_BYTES) throw new ImageReadException(413, "ภาพต้องมีขนาดไม่เกิน 8 MB");
                try (InputStream stream = entity.getContent()) { return new Hop(200, null, readBounded(stream, deadline)); }
            }
        }
    }

    static byte[] readBounded(InputStream input, long deadline) throws IOException {
        var output = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        for (int size; (size = input.read(buffer)) != -1;) {
            checkDeadline(deadline);
            if (output.size() + size > LocalProductImageReader.MAX_IMAGE_BYTES) throw new ImageReadException(413, "ภาพต้องมีขนาดไม่เกิน 8 MB");
            output.write(buffer, 0, size);
        }
        return output.toByteArray();
    }

    static Download inspect(byte[] bytes) throws IOException {
        if (bytes == null || bytes.length == 0) throw new ImageReadException(422, "ลิงก์นี้ไม่มีภาพ");
        if (bytes.length > LocalProductImageReader.MAX_IMAGE_BYTES) throw new ImageReadException(413, "ภาพต้องมีขนาดไม่เกิน 8 MB");
        try (var input = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw new ImageReadException(422, "ลิงก์นี้ไม่ใช่ภาพ PNG หรือ JPEG กรุณาคัดลอกลิงก์ของภาพโดยตรง");
            var reader = readers.next();
            try {
                reader.setInput(input, true, true);
                String format = reader.getFormatName().toLowerCase(Locale.ROOT);
                if (!format.equals("png") && !format.equals("jpeg") && !format.equals("jpg")) throw new ImageReadException(422, "รองรับลิงก์ภาพ PNG และ JPEG เท่านั้น");
                int width = reader.getWidth(0), height = reader.getHeight(0);
                if (width < 20 || height < 20 || (long) width * height > 16_000_000) throw new ImageReadException(422, "ภาพต้องมีขนาดอย่างน้อย 20 × 20 และไม่เกิน 16 ล้านพิกเซล");
                return new Download(bytes, format.equals("png") ? "image/png" : "image/jpeg");
            } finally { reader.dispose(); }
        }
    }

    private static void checkDeadline(long deadline) {
        if (System.nanoTime() >= deadline) throw new ImageReadException(504, "โหลดภาพนานเกินกำหนด กรุณาลองใหม่หรือเลือกไฟล์แทน");
    }
}
