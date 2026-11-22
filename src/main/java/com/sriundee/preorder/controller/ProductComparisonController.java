package com.sriundee.preorder.controller;

import java.io.IOException;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ResponseBody;

import com.sriundee.preorder.service.ProductComparisonService;

import jakarta.servlet.http.HttpServletRequest;

@Controller
public class ProductComparisonController {
    private static final Logger LOG = LoggerFactory.getLogger(ProductComparisonController.class);
    private final ProductComparisonService service;

    public ProductComparisonController(ProductComparisonService service) { this.service = service; }

    @GetMapping("/product-comparison")
    public String index() { return "product/comparison"; }

    @GetMapping("/product-comparison/data")
    @ResponseBody
    public ResponseEntity<?> data(HttpServletRequest request) {
        if (request.getSession(false) == null
                || request.getSession(false).getAttribute(LoginController.SESSION_USER_ID) == null) {
            return ResponseEntity.status(401).cacheControl(CacheControl.noStore())
                    .body(Map.of("message", "กรุณาเข้าสู่ระบบก่อนดูรายงาน"));
        }
        try {
            return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.load());
        } catch (IOException error) {
            LOG.warn("Unable to read product comparison source", error);
            return ResponseEntity.status(503).cacheControl(CacheControl.noStore())
                    .body(Map.of("message", "อ่านไฟล์ Excel ต้นทางไม่ได้ กรุณาตรวจตำแหน่งไฟล์และรูปแบบชีต Orders แล้วลองใหม่"));
        } catch (Exception error) {
            LOG.error("Unable to compare product catalogue", error);
            return ResponseEntity.status(503).cacheControl(CacheControl.noStore())
                    .body(Map.of("message", "เชื่อมต่อฐานข้อมูลไม่สำเร็จ กรุณาลองอัปเดตอีกครั้ง"));
        }
    }
}
