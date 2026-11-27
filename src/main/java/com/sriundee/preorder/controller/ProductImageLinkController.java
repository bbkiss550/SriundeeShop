package com.sriundee.preorder.controller;

import java.util.Map;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import com.sriundee.preorder.service.ProductImageLinkService;
import com.sriundee.preorder.service.LocalProductImageReader.ImageReadException;

@RestController
@RequestMapping("/product/setup/image")
public class ProductImageLinkController {
    private final ProductImageLinkService service;
    public ProductImageLinkController(ProductImageLinkService service) { this.service = service; }
    public record LinkInput(String url) {}

    @PostMapping(value = "/link", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<byte[]> load(@RequestBody LinkInput input) {
        var image = service.download(input == null ? null : input.url());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .header("X-Content-Type-Options", "nosniff")
                .contentType(MediaType.parseMediaType(image.contentType())).body(image.bytes());
    }

    @ExceptionHandler(ImageReadException.class)
    public ResponseEntity<?> invalid(ImageReadException error) {
        return ResponseEntity.status(error.status()).cacheControl(CacheControl.noStore()).body(Map.of("message", error.getMessage()));
    }
}
