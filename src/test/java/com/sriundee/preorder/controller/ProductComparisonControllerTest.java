package com.sriundee.preorder.controller;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.io.IOException;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.sriundee.preorder.config.LoginInterceptor;
import com.sriundee.preorder.service.ProductComparisonService;

class ProductComparisonControllerTest {
    ProductComparisonService service;
    MockMvc mvc;

    @BeforeEach
    void setup() {
        service = mock(ProductComparisonService.class);
        mvc = MockMvcBuilders.standaloneSetup(new ProductComparisonController(service))
                .addInterceptors(new LoginInterceptor()).build();
    }

    @Test
    void requiresExistingShopSessionForPageAndData() throws Exception {
        mvc.perform(get("/product-comparison")).andExpect(status().is3xxRedirection()).andExpect(redirectedUrl("/login"));
        mvc.perform(get("/product-comparison/data")).andExpect(status().is3xxRedirection()).andExpect(redirectedUrl("/login"));
        verifyNoInteractions(service);
    }

    @Test
    void returnsFreshUncachedDataForAuthenticatedRequests() throws Exception {
        var empty = new ProductComparisonService.Report(Instant.EPOCH, "source.xlsx", Instant.EPOCH,
                Map.of("Orders", 0), 0, 0, List.of(), List.of(), List.of(), List.of());
        when(service.load()).thenReturn(empty);
        mvc.perform(get("/product-comparison/data").sessionAttr(LoginController.SESSION_USER_ID, 1))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.sourceFile").value("source.xlsx"))
                .andExpect(jsonPath("$.missing").isArray());
    }

    @Test
    void sourceFailureIsNotReportedAsZeroProducts() throws Exception {
        when(service.load()).thenThrow(new IOException("private filesystem details"));
        mvc.perform(get("/product-comparison/data").sessionAttr(LoginController.SESSION_USER_ID, 1))
                .andExpect(status().isServiceUnavailable()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.message").isNotEmpty()).andExpect(jsonPath("$.systemProducts").doesNotExist());
    }
}
