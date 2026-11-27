package com.sriundee.preorder.service;

import static org.assertj.core.api.Assertions.*;
import java.awt.image.BufferedImage;
import java.io.*;
import java.net.InetAddress;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import com.sriundee.preorder.service.LocalProductImageReader.ImageReadException;

class ProductImageLinkServiceTest {
    private byte[] png() throws IOException {
        var out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(40, 40, BufferedImage.TYPE_INT_RGB), "png", out);
        return out.toByteArray();
    }
    private InetAddress[] publicIp() throws IOException { return new InetAddress[]{InetAddress.getByName("8.8.8.8")}; }

    @Test void publicImageIsInspectedAndReturnedWithoutDependingOnFilenameOrDatabase() throws Exception {
        byte[] image = png();
        var service = new ProductImageLinkService(host -> publicIpUnchecked(), (uri, addresses, deadline) -> {
            assertThat(uri.getRawQuery()).isEqualTo("format=png&name=orig");
            assertThat(addresses[0].getHostAddress()).isEqualTo("8.8.8.8");
            return new ProductImageLinkService.Hop(200, null, image);
        });
        var result = service.download("https://images.example/image?format=png&name=orig");
        assertThat(result.contentType()).isEqualTo("image/png");
        assertThat(result.bytes()).isEqualTo(image);
    }
    private InetAddress[] publicIpUnchecked() throws java.net.UnknownHostException { return new InetAddress[]{InetAddress.getByName("8.8.8.8")}; }

    @Test void invalidSchemesCredentialsPortsAndBrokenUrlsNeverReachTheNetwork() {
        for (String url : new String[]{null, "", "file:///etc/passwd", "ftp://example.com/x.png", "http://user:pass@example.com/x", "http://example.com:5432/x", "https://", "not a url"}) {
            assertThatThrownBy(() -> ProductImageLinkService.validateUri(url)).isInstanceOfSatisfying(ImageReadException.class, error -> assertThat(error.status()).isEqualTo(400));
        }
    }

    @Test void privateLoopbackMetadataAndTransitionAddressesAreRejected() throws Exception {
        for (String address : new String[]{"127.0.0.1", "0.0.0.0", "10.0.0.1", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "198.18.0.1", "192.0.2.1", "224.0.0.1", "::1", "::ffff:127.0.0.1", "fd00::1", "fe80::1", "2001:db8::1", "2002:7f00:1::"}) {
            assertThat(ProductImageLinkService.publicAddress(InetAddress.getByName(address))).as(address).isFalse();
        }
        assertThat(ProductImageLinkService.publicAddress(InetAddress.getByName("8.8.8.8"))).isTrue();
        assertThat(ProductImageLinkService.publicAddress(InetAddress.getByName("2606:4700:4700::1111"))).isTrue();
    }

    @Test void mixedDnsAnswersAreBlockedBeforeConnecting() throws Exception {
        var calls = new AtomicInteger();
        var service = new ProductImageLinkService(host -> new InetAddress[]{InetAddress.getByName("8.8.8.8"), InetAddress.getByName("127.0.0.1")},
                (uri, addresses, deadline) -> { calls.incrementAndGet(); return null; });
        assertThatThrownBy(() -> service.download("https://images.example/photo")).isInstanceOf(ImageReadException.class);
        assertThat(calls).hasValue(0);
    }

    @Test void redirectTargetsAreRevalidatedAndCannotReachPrivateAddresses() {
        var calls = new AtomicInteger();
        var service = new ProductImageLinkService(host -> host.equals("images.example") ? publicIpUnchecked() : new InetAddress[]{InetAddress.getByName(host)},
                (uri, addresses, deadline) -> { calls.incrementAndGet(); return new ProductImageLinkService.Hop(302, "http://127.0.0.1/private", null); });
        assertThatThrownBy(() -> service.download("https://images.example/photo")).isInstanceOfSatisfying(ImageReadException.class, error -> assertThat(error.status()).isEqualTo(400));
        assertThat(calls).hasValue(1);
    }

    @Test void relativePublicRedirectIsSupportedAndRedirectLoopsAreBounded() throws Exception {
        byte[] image = png();
        var calls = new AtomicInteger();
        var service = new ProductImageLinkService(host -> publicIpUnchecked(), (uri, addresses, deadline) ->
                calls.incrementAndGet() == 1 ? new ProductImageLinkService.Hop(302, "/photo.png", null) : new ProductImageLinkService.Hop(200, null, image));
        assertThat(service.download("https://images.example/start").bytes()).isEqualTo(image);
        var loop = new ProductImageLinkService(host -> publicIpUnchecked(), (uri, addresses, deadline) -> new ProductImageLinkService.Hop(302, "/again", null));
        assertThatThrownBy(() -> loop.download("https://images.example/start")).isInstanceOfSatisfying(ImageReadException.class, error -> assertThat(error.status()).isEqualTo(422));
    }

    @Test void HtmlAndUnsupportedImagesAreNotReturnedAsUploadedImages() throws Exception {
        assertThatThrownBy(() -> ProductImageLinkService.inspect("<html>Login required</html>".getBytes())).isInstanceOf(ImageReadException.class);
        var out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(40, 40, BufferedImage.TYPE_INT_RGB), "gif", out);
        assertThatThrownBy(() -> ProductImageLinkService.inspect(out.toByteArray())).isInstanceOf(ImageReadException.class);
    }

    @Test void imagesOutsidePixelOrByteLimitsAreRejected() throws Exception {
        byte[] largeHeader = png();
        var buffer = java.nio.ByteBuffer.wrap(largeHeader);
        buffer.putInt(16, 5000).putInt(20, 4000);
        var crc = new java.util.zip.CRC32(); crc.update(largeHeader, 12, 17); buffer.putInt(29, (int) crc.getValue());
        assertThatThrownBy(() -> ProductImageLinkService.inspect(largeHeader)).isInstanceOf(ImageReadException.class);
        byte[] tooLarge = new byte[(int) LocalProductImageReader.MAX_IMAGE_BYTES + 1];
        assertThatThrownBy(() -> ProductImageLinkService.readBounded(new ByteArrayInputStream(tooLarge), System.nanoTime() + TimeUnit.SECONDS.toNanos(10)))
                .isInstanceOfSatisfying(ImageReadException.class, error -> assertThat(error.status()).isEqualTo(413));
    }

    @Test void expiredDownloadsAndRemoteErrorsProduceActionableErrors() {
        assertThatThrownBy(() -> ProductImageLinkService.readBounded(new ByteArrayInputStream(new byte[]{1}), 0))
                .isInstanceOfSatisfying(ImageReadException.class, error -> assertThat(error.status()).isEqualTo(504));
        var service = new ProductImageLinkService(host -> publicIpUnchecked(), (uri, addresses, deadline) -> new ProductImageLinkService.Hop(403, null, null));
        assertThatThrownBy(() -> service.download("https://images.example/private.png"))
                .isInstanceOfSatisfying(ImageReadException.class, error -> assertThat(error.status()).isEqualTo(422));
    }
}
