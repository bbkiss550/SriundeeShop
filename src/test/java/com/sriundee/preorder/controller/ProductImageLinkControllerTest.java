package com.sriundee.preorder.controller;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import com.sriundee.preorder.config.LoginInterceptor;
import com.sriundee.preorder.service.ProductImageLinkService;
import com.sriundee.preorder.service.LocalProductImageReader.ImageReadException;

class ProductImageLinkControllerTest {
    ProductImageLinkService service;
    MockMvc mvc;
    @BeforeEach void setup() {
        service = mock(ProductImageLinkService.class);
        mvc = MockMvcBuilders.standaloneSetup(new ProductImageLinkController(service)).addInterceptors(new LoginInterceptor()).build();
    }
    @Test void linkDownloadRequiresLogin() throws Exception {
        mvc.perform(post("/product/setup/image/link").contentType(MediaType.APPLICATION_JSON).content("{\"url\":\"https://example.com/image.png\"}"))
                .andExpect(status().is3xxRedirection()).andExpect(redirectedUrl("/login"));
        verifyNoInteractions(service);
    }
    @Test void returnsImageBytesForCropWithoutCachingOrCallingAi() throws Exception {
        when(service.download("https://example.com/image.png")).thenReturn(new ProductImageLinkService.Download(new byte[]{1,2,3}, "image/png"));
        mvc.perform(post("/product/setup/image/link").sessionAttr(LoginController.SESSION_USER_ID, 1).contentType(MediaType.APPLICATION_JSON).content("{\"url\":\"https://example.com/image.png\"}"))
                .andExpect(status().isOk()).andExpect(content().contentType("image/png")).andExpect(content().bytes(new byte[]{1,2,3}))
                .andExpect(header().string("Cache-Control", "no-store")).andExpect(header().string("X-Content-Type-Options", "nosniff"));
    }
    @Test void linkFailureIsReturnedAsJsonForTheForm() throws Exception {
        when(service.download("https://example.com/image.png")).thenThrow(new ImageReadException(413,"ภาพต้องมีขนาดไม่เกิน 8 MB"));
        mvc.perform(post("/product/setup/image/link").sessionAttr(LoginController.SESSION_USER_ID, 1).contentType(MediaType.APPLICATION_JSON).content("{\"url\":\"https://example.com/image.png\"}"))
                .andExpect(status().isPayloadTooLarge()).andExpect(jsonPath("$.message").value("ภาพต้องมีขนาดไม่เกิน 8 MB"));
    }
}
